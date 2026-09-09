"use client";

import { type ReactNode, useActionState, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { formatPeriod } from "@/lib/periods";
import {
	PRIMARY_METRIC,
	REPORT_FIELDS,
	type ReportFieldDefinition,
	primaryMetricDelta,
	toScaledInteger,
} from "@/lib/report-fields";
import { saveReport } from "@/lib/server/reports/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";
import type { ReportFormContext, ReportFormValues } from "@/lib/types/reports";
import { cn } from "@/lib/utils";

import { describedBy, Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { MetricDeltaText } from "@/components/metric-delta";

import { LinkButton } from "@/components/link-button";
import { ReturnedNotice } from "./returned-notice";

const FORM_ID = "report-form";

function sanitiseDecimal(field: ReportFieldDefinition, raw: string): string {
	const decimals = field.decimals ?? 0;
	const cleaned = raw.replace(/[^\d.]/g, "");
	const [whole = "", ...rest] = cleaned.split(".");
	const digits = String(field.max ?? 999).length;
	const head = whole.slice(0, digits);
	if (!cleaned.includes(".") || decimals === 0) return head;
	return `${head}.${rest.join("").slice(0, decimals)}`;
}

/**
 * The submission screen: one form, every field declared in
 * `lib/report-fields.ts`, the period's planned figure sitting beside the value
 * being typed, and an explicit confirmation before anything reaches TWD.
 */
export function ReportForm({
	context,
	defaultValues,
	reportId,
	isResubmission,
	isUnfilled = false,
	cancelHref,
	evidence,
}: {
	context: ReportFormContext;
	defaultValues: ReportFormValues;
	reportId: string | null;
	/** True when fixing a report TWD returned. */
	isResubmission: boolean;
	/**
	 * The draft exists but nothing has been typed into it yet. The status line
	 * says so rather than implying nothing has been stored: choosing the period
	 * persisted this report, which is what makes the files panel usable.
	 */
	isUnfilled?: boolean;
	cancelHref: string;
	/**
	 * The supporting-files panel, rendered between the last field and the action
	 * bar. A slot rather than an import, because this component must not depend
	 * on the attachments feature: `/reports/new` has no report id to attach to
	 * yet and passes nothing.
	 */
	evidence?: ReactNode;
}) {
	const [state, formAction, pending] = useActionState(
		saveReport,
		EMPTY_ACTION_STATE,
	);
	const [values, setValues] = useState(defaultValues);
	const [dirty, setDirty] = useState(false);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const formRef = useRef<HTMLFormElement>(null);
	const intentRef = useRef<HTMLInputElement>(null);

	// Nobody should lose a half-typed monthly report to a stray navigation.
	useEffect(() => {
		if (!dirty) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	function update<K extends keyof ReportFormValues>(
		key: K,
		value: ReportFormValues[K],
	) {
		setValues((current) => ({ ...current, [key]: value }));
		setDirty(true);
	}

	function submitWith(intent: "draft" | "submit") {
		if (intentRef.current) intentRef.current.value = intent;
		setDirty(false);
	}

	const fieldErrors = state.fieldErrors ?? {};
	const actual = values[PRIMARY_METRIC.name];
	const delta =
		context.planned && actual ? primaryMetricDelta(actual, context.planned) : null;

	const previous = context.previousApproved;
	const belowPrevious =
		previous !== null &&
		(() => {
			const current = toScaledInteger(PRIMARY_METRIC, actual);
			const approved = toScaledInteger(PRIMARY_METRIC, previous.value);
			return current !== null && approved !== null && current < approved;
		})();

	const missingRequired = REPORT_FIELDS.filter(
		(field) => field.required && values[field.name].trim() === "",
	);
	const readyToSubmit = missingRequired.length === 0;

	return (
		<>
			<form
				id={FORM_ID}
				ref={formRef}
				action={formAction}
				className="space-y-6"
			>
				<input type="hidden" name="intent" ref={intentRef} defaultValue="draft" />
				<input type="hidden" name="reportId" value={reportId ?? ""} readOnly />
				<input
					type="hidden"
					name="projectId"
					value={context.projectId}
					readOnly
				/>
				<input type="hidden" name="period" value={context.period} readOnly />

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				{context.returnComment && (
					<ReturnedNotice
						comment={context.returnComment.comment}
						actedBy={context.returnComment.actedBy}
						actedAt={context.returnComment.actedAt}
					/>
				)}

				{context.encodedOnBehalf && (
					<div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
						<span className="font-medium">Encoding on behalf of SLW.</span> This
						report will be permanently marked as encoded by Tanauan Water
						District, and recorded against your name — not an SLW account.
					</div>
				)}

				<Card>
					<CardHeader>
						<CardTitle>
							{context.projectName} · {formatPeriod(context.period)}
						</CardTitle>
						{/*
						  This form is opened once a month by someone who does not live
						  in it. "Planned baseline" is a term this system invents, so it
						  is explained here — where it first appears — rather than in a
						  help page nobody opens.
						*/}
						<CardDescription className="text-pretty">
							Report where this project stands at the end of{" "}
							{formatPeriod(context.period)}.{" "}
							{context.planned
								? `The planned baseline — the schedule agreed when TWD registered this project — puts this period at ${context.planned}%.`
								: "This period has no figure in the planned baseline, so there is nothing to measure it against."}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-5">
						{REPORT_FIELDS.map((field) => {
							const isPrimary = field.name === PRIMARY_METRIC.name;
							const label = field.unit
								? `${field.label} (${field.unit})`
								: field.label;

							return (
								<Field
									key={field.name}
									label={field.required ? label : `${label} (optional)`}
									htmlFor={field.name}
									hint={field.hint}
									errors={fieldErrors[field.name]}
								>
									{field.control === "decimal" ? (
										/*
										  THE COMPARISON IS THE STAR. This is the one decision the
										  submitter actually makes each month, so the figure being
										  typed and the figure it is measured against sit side by
										  side, at the same size, with the verdict underneath —
										  rather than the plan being a note the submitter has to
										  remember from the card header.

										  `aria-live="polite"` on the verdict, so a screen reader
										  hears the comparison update as the number is typed. The
										  hint and error ids are wired by hand here because the
										  child of `Field` is a composed block, not a single input.
										*/
										<div className="space-y-3">
											{/*
											  THE COMPARISON SURVIVES THE PHONE. On a wide screen
											  the entered figure and the planned figure sit side by
											  side, separated by a rule. At 375px there is no room
											  for two columns of 20px numerals, so they stack and
											  the rule becomes a horizontal one — the pairing is
											  still explicit, still adjacent, still the loudest
											  thing in the card. The input is `h-12` on touch (48px,
											  above the 44px floor) and `text-xl`, which is well
											  over the 16px iOS zoom threshold.
											*/}
											<div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-x-8 sm:gap-y-3">
												<div className="space-y-1.5">
													<span
														id={`${field.name}-entered-label`}
														className="eyebrow block"
													>
														You are reporting
													</span>
													<div className="flex items-baseline gap-1.5">
														<Input
															id={field.name}
															name={field.name}
															value={values[field.name]}
															onChange={(event) =>
																update(
																	field.name,
																	sanitiseDecimal(field, event.target.value),
																)
															}
															inputMode="decimal"
															autoComplete="off"
															aria-invalid={
																Boolean(fieldErrors[field.name]) || undefined
															}
															aria-describedby={describedBy(field.name, {
																hint: Boolean(field.hint),
																error: Boolean(fieldErrors[field.name]),
																extra: isPrimary
																	? `${field.name}-comparison`
																	: undefined,
															})}
															className="num h-12 w-32 text-right text-xl font-semibold sm:h-11 sm:w-28"
														/>
														{field.unit && (
															<span className="num text-xl font-semibold text-muted-foreground">
																{field.unit}
															</span>
														)}
													</div>
												</div>

												{isPrimary && (
													<div className="space-y-1.5 border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-8">
														<span className="eyebrow block">
															Planned for this period
														</span>
														<div className="num text-xl font-medium text-muted-foreground">
															{context.planned ? (
																<>
																	{context.planned}
																	{field.unit}
																</>
															) : (
																"—"
															)}
														</div>
													</div>
												)}
											</div>

											{isPrimary && (
												<p
													id={`${field.name}-comparison`}
													aria-live="polite"
													className="text-sm"
												>
													{delta ? (
														<MetricDeltaText delta={delta} />
													) : (
														<span className="text-muted-foreground">
															{context.planned
																? "Enter a figure to compare it against the plan."
																: "This period has no planned figure, so there is nothing to compare against."}
														</span>
													)}
												</p>
											)}
										</div>
									) : (
										<Textarea
											id={field.name}
											name={field.name}
											rows={field.rows}
											maxLength={field.maxLength}
											placeholder={field.placeholder}
											value={values[field.name]}
											onChange={(event) =>
												update(field.name, event.target.value)
											}
											aria-invalid={
												Boolean(fieldErrors[field.name]) || undefined
											}
										/>
									)}
								</Field>
							);
						})}
					</CardContent>
				</Card>

				{previous && (
					<Card>
						<CardHeader>
							<CardTitle>Correction of approved figures</CardTitle>
							<CardDescription>
								{formatPeriod(previous.period)} was approved at {previous.value}
								{PRIMARY_METRIC.unit}. Accomplishment is cumulative, so a lower
								figure is only accepted when it is declared a correction.
							</CardDescription>
						</CardHeader>
						<CardContent className="space-y-4">
							{belowPrevious && !values.isCorrection && (
								<p
									role="alert"
									className="rounded-lg border border-status-returned-foreground/25 bg-status-returned px-4 py-3 text-sm leading-relaxed font-medium text-status-returned-foreground text-pretty"
								>
									The figure entered is below the approved{" "}
									<span className="num">
										{previous.value}
										{PRIMARY_METRIC.unit}
									</span>
									. Declare a correction below, or check the figure before
									submitting.
								</p>
							)}
							<div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3.5">
								<input
									id="isCorrection"
									name="isCorrection"
									type="checkbox"
									checked={values.isCorrection}
									onChange={(event) =>
										update("isCorrection", event.target.checked)
									}
									className="mt-0.5 size-4 shrink-0 rounded-sm border-border accent-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
								/>
								<label
									htmlFor="isCorrection"
									className="text-sm leading-normal font-medium"
								>
									This report corrects a previously approved figure.
								</label>
							</div>
							{values.isCorrection && (
								<Field
									label="Reason for the correction"
									htmlFor="correctionReason"
									hint="Recorded permanently with the report."
									errors={fieldErrors.correctionReason}
								>
									<Textarea
										id="correctionReason"
										name="correctionReason"
										rows={3}
										maxLength={1000}
										value={values.correctionReason}
										onChange={(event) =>
											update("correctionReason", event.target.value)
										}
										aria-invalid={
											Boolean(fieldErrors.correctionReason) || undefined
										}
									/>
								</Field>
							)}
						</CardContent>
					</Card>
				)}

				{/*
				  EVIDENCE SITS ABOVE THE ACTION BAR (TWD's call, 2026-09-09). It
				  used to be rendered by the page as a sibling AFTER this form, which
				  put "Supporting files" below a bar that says "Save draft / Submit
				  to TWD" — the bar read as the end of the screen, and the files it
				  is asking you to attach appeared after the decision to submit.
				  Figures, then evidence, then the decision.

				  It is rendered INSIDE the `<form>`, which is safe and checked: the
				  panel contains no `<form>` of its own (it drives server actions
				  through `useTransition`), its file input carries no `name` so it
				  contributes nothing to this form's payload, and every button in it
				  is `type="button"` so none of them can submit this report.
				*/}
				{evidence}

				{/*
				  The action bar sticks to the bottom of the viewport. This form is
				  filled in once a month by someone who is not in it often, and it
				  is long enough to scroll: "Save draft" has to be reachable from
				  wherever they happen to be, not only from the end.
				*/}
				{/*
				  The gutters here must track PageShell's, which is now
				  `px-4 sm:px-6 lg:px-8` — a fixed `-mx-6` left a 8px sliver of
				  page showing down each side of the bar at phone widths.
				  `pb-safe` keeps "Submit to TWD" clear of the iOS home
				  indicator, which otherwise sits directly over it.
				*/}
				<div className="sticky bottom-0 -mx-4 flex flex-col gap-3 border-t bg-background/90 px-4 py-4 pb-safe backdrop-blur-md sm:-mx-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6 lg:-mx-8 lg:px-8">
					<p
						aria-live="polite"
						className={cn(
							"max-w-md text-sm leading-normal text-pretty",
							dirty
								? "font-medium text-status-returned-foreground"
								: "text-muted-foreground",
						)}
					>
						{dirty
							? "Unsaved changes — press Save draft to keep them."
							: state.ok
								? "Draft saved. Only your organisation can see it."
								: isUnfilled
									? "Draft started and saved. Nothing has been filled in yet, and only your organisation can see it."
									: "Drafts are private to your organisation until you submit."}
					</p>
					{/*
					  🔴 CANCEL LEAVES THE BAR BELOW `sm`. Three controls plus the
					  32px gutters need about 333px; a 320px device gives 288, and
					  the overflow clipped "Cancel" off the left edge. Rather than
					  shrink type or squeeze padding, the least important control
					  steps out: leaving this screen is already offered by the
					  "← Progress reports" back link at the top of the page, so
					  nothing is lost, while "Save draft" and "Submit to TWD" —
					  the two that change state — get the whole row and stay well
					  above the 44px touch floor.
					*/}
					<div className="flex items-center gap-2 [&>*]:h-11 sm:[&>*]:h-9">
						<LinkButton
							href={cancelHref}
							variant="ghost"
							className="hidden shrink-0 sm:inline-flex"
						>
							Cancel
						</LinkButton>
						<Button
							type="submit"
							variant="outline"
							disabled={pending}
							onClick={() => submitWith("draft")}
							className="flex-1 sm:flex-none"
						>
							{pending ? "Saving…" : "Save draft"}
						</Button>
						<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
							<DialogTrigger
								render={
									<Button
										disabled={pending || !readyToSubmit}
										className="min-w-0 flex-1 sm:flex-none"
									/>
								}
							>
								{isResubmission ? "Resubmit to TWD" : "Submit to TWD"}
							</DialogTrigger>
							<DialogContent className="sm:max-w-md">
								<DialogHeader>
									<DialogTitle>
										{isResubmission ? "Resubmit" : "Submit"}{" "}
										{formatPeriod(context.period)} to TWD?
									</DialogTitle>
									<DialogDescription>
										This is a formal submission from your organisation to
										Tanauan Water District.
									</DialogDescription>
								</DialogHeader>

								<div className="space-y-3 text-sm">
									<dl className="space-y-1">
										<div className="flex justify-between gap-4">
											<dt className="text-muted-foreground">Project</dt>
											<dd className="text-right font-medium">
												{context.projectName}
											</dd>
										</div>
										<div className="flex justify-between gap-4">
											<dt className="text-muted-foreground">Period</dt>
											<dd className="font-medium">
												{formatPeriod(context.period)}
											</dd>
										</div>
										<div className="flex justify-between gap-4">
											<dt className="text-muted-foreground">
												{PRIMARY_METRIC.label}
											</dt>
											<dd className="num">
												{actual || "—"}
												{PRIMARY_METRIC.unit}
												{context.planned && (
													<span className="text-muted-foreground">
														{" "}
														vs {context.planned}
														{PRIMARY_METRIC.unit} planned
													</span>
												)}
											</dd>
										</div>
									</dl>
									<div>
										<p className="font-medium">What happens next</p>
										<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
											<li>TWD reviews the report.</li>
											<li>
												You can no longer edit it. If TWD needs a change, they
												return it with a comment and it comes back to you.
											</li>
											<li>Nothing is deleted; the submission is recorded.</li>
										</ul>
									</div>
								</div>

								<DialogFooter>
									<Button
										type="button"
										variant="outline"
										onClick={() => setConfirmOpen(false)}
										disabled={pending}
									>
										Keep editing
									</Button>
									<Button
										type="button"
										disabled={pending}
										onClick={() => {
											submitWith("submit");
											setConfirmOpen(false);
											formRef.current?.requestSubmit();
										}}
									>
										{isResubmission ? "Resubmit" : "Submit"} to TWD
									</Button>
								</DialogFooter>
							</DialogContent>
						</Dialog>
					</div>
				</div>

				{!readyToSubmit && (
					<p className="text-right text-xs text-muted-foreground text-pretty">
						{missingRequired.map((field) => field.label).join(" and ")} must be
						filled in before this can be submitted.
					</p>
				)}
			</form>
		</>
	);
}
