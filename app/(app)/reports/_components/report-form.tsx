"use client";

import { useActionState, useEffect, useRef, useState } from "react";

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

import { Field } from "@/components/field";

import { LinkButton } from "../../_components/link-button";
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

				{state.formError && (
					<div
						role="alert"
						className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
					>
						{state.formError}
					</div>
				)}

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
						<CardDescription>
							{context.planned
								? `The planned baseline for this period is ${context.planned}%.`
								: "This period has no planned figure in the baseline."}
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
										<div className="space-y-2">
											<div className="flex flex-wrap items-center gap-3">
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
													aria-describedby={
														isPrimary ? `${field.name}-comparison` : undefined
													}
													className="w-32 text-right font-mono tabular-nums"
												/>
												{isPrimary && context.planned && (
													<span className="text-sm text-muted-foreground">
														Planned: {" "}
														<span className="font-mono tabular-nums">
															{context.planned}
															{field.unit}
														</span>
													</span>
												)}
											</div>
											{isPrimary && (
												<p
													id={`${field.name}-comparison`}
													aria-live="polite"
													className={cn(
														"text-sm",
														delta?.state === "behind"
															? "font-medium text-status-returned-foreground"
															: "text-muted-foreground",
													)}
												>
													{delta
														? delta.text
														: "Enter a figure to compare it against the plan."}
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
									className="rounded-lg bg-status-returned px-3 py-2 text-sm text-status-returned-foreground"
								>
									The figure entered is below the approved{" "}
									{previous.value}
									{PRIMARY_METRIC.unit}. Declare a correction below, or check
									the figure before submitting.
								</p>
							)}
							<div className="flex items-start gap-3">
								<input
									id="isCorrection"
									name="isCorrection"
									type="checkbox"
									checked={values.isCorrection}
									onChange={(event) =>
										update("isCorrection", event.target.checked)
									}
									className="mt-0.5 size-4 rounded-sm border-border accent-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
								/>
								<label htmlFor="isCorrection" className="text-sm">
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

				<div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
					<p
						aria-live="polite"
						className={cn(
							"text-sm",
							dirty ? "text-status-returned-foreground" : "text-muted-foreground",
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
					<div className="flex items-center gap-2">
						<LinkButton href={cancelHref} variant="ghost">
							Cancel
						</LinkButton>
						<Button
							type="submit"
							variant="outline"
							disabled={pending}
							onClick={() => submitWith("draft")}
						>
							{pending ? "Saving…" : "Save draft"}
						</Button>
						<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
							<DialogTrigger
								render={<Button disabled={pending || !readyToSubmit} />}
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
											<dd className="font-mono tabular-nums">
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
										<ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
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
					<p className="text-right text-xs text-muted-foreground">
						{missingRequired.map((field) => field.label).join(" and ")} must be
						filled in before this can be submitted.
					</p>
				)}
			</form>
		</>
	);
}
