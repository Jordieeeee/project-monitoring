"use client";

import { useActionState, useState } from "react";

import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import { MAX_REVIEW_COMMENT } from "@/lib/review-rules";
import { approveReport, returnReport } from "@/lib/server/review/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

/**
 * The two decisions, and nothing else.
 *
 * They sit at opposite ends of the panel: approving is permanent and returning
 * reaches another organisation, so neither should ever be the accidental
 * neighbour of the other. Both state their consequence before they are taken.
 */
export function ReviewDecision({
	reportId,
	projectName,
	period,
	actual,
	planned,
	varianceText,
	submitterOrg,
}: {
	reportId: string;
	projectName: string;
	period: string;
	actual: string;
	planned: string | null;
	varianceText: string | null;
	submitterOrg: string;
}) {
	const [approveState, approveAction, approvePending] = useActionState(
		approveReport.bind(null, reportId),
		EMPTY_ACTION_STATE,
	);
	const [returnState, returnAction, returnPending] = useActionState(
		returnReport.bind(null, reportId),
		EMPTY_ACTION_STATE,
	);
	const [approveOpen, setApproveOpen] = useState(false);
	const [returnOpen, setReturnOpen] = useState(false);
	const [comment, setComment] = useState("");

	const pending = approvePending || returnPending;
	const formError = approveState.formError ?? returnState.formError;
	const commentErrors = returnState.fieldErrors?.comments;

	/**
	 * What is about to become permanent, restated inside the dialog. The
	 * reviewer has scrolled past the figures to reach this button, so the
	 * confirmation repeats them rather than asking them to remember.
	 */
	const figures = (
		<dl className="divide-y rounded-lg border bg-muted/30 px-3.5 text-sm">
			<div className="flex justify-between gap-4 py-2">
				<dt className="text-muted-foreground">Project</dt>
				<dd className="text-right font-medium text-balance">{projectName}</dd>
			</div>
			<div className="flex justify-between gap-4 py-2">
				<dt className="text-muted-foreground">Period</dt>
				<dd className="num font-medium">{formatPeriod(period)}</dd>
			</div>
			<div className="flex justify-between gap-4 py-2">
				<dt className="text-muted-foreground">{PRIMARY_METRIC.label}</dt>
				<dd className="num text-right font-semibold">
					{formatReportValue(PRIMARY_METRIC, actual)}
					{planned && (
						<span className="font-normal text-muted-foreground">
							{" "}
							vs {formatReportValue(PRIMARY_METRIC, planned)} planned
						</span>
					)}
				</dd>
			</div>
			{varianceText && (
				<div className="flex justify-between gap-4 py-2">
					<dt className="text-muted-foreground">Variance</dt>
					<dd className="text-right font-medium">{varianceText}</dd>
				</div>
			)}
		</dl>
	);

	return (
		<section
			aria-labelledby="decision-heading"
			className="rounded-xl border-2 border-foreground/15 bg-card p-6"
		>
			<h2
				id="decision-heading"
				className="text-lg font-semibold tracking-tight"
			>
				Your decision
			</h2>
			<p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground text-pretty">
				Approve to accept this report into Tanauan Water District&rsquo;s
				official record, or return it to {submitterOrg} with the correction they
				need to make.
			</p>

			{formError && <FormAlert className="mt-4">{formError}</FormAlert>}

			{/*
			  The two decisions sit at opposite ends of the panel with a hard gap
			  between them. Approving is permanent and returning reaches another
			  organisation, so neither is ever the accidental neighbour of the
			  other — `gap-12` is the mis-click margin, not decoration.

			  🔴 ON TOUCH that margin has to be bigger, not smaller. Stacked at
			  375px the two controls would otherwise end up 24px apart, which is
			  inside the range of a mis-tap for a GM deciding one-handed between
			  meetings — and one of these two outcomes is irreversible. So the
			  mobile gap is 40px of dead space, each trigger is a full-width
			  48px target, and the explanation of what each does stays attached
			  to its own button. The confirmation dialogs are unchanged: neither
			  decision is ever one tap.
			*/}
			<div className="mt-6 flex flex-col gap-y-10 border-t pt-6 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-x-12 sm:gap-y-6">
				<div className="space-y-2 sm:max-w-xs [&_button]:w-full [&_button]:sm:w-auto">
					<Dialog open={returnOpen} onOpenChange={setReturnOpen}>
						<DialogTrigger
							render={
								<Button variant="outline" size="lg" disabled={pending} />
							}
						>
							Return for correction
						</DialogTrigger>
						<DialogContent className="sm:max-w-lg">
							<DialogHeader>
								<DialogTitle>
									Return {formatPeriod(period)} to {submitterOrg}?
								</DialogTitle>
								<DialogDescription>
									Your comment is sent to {submitterOrg}. Write it as a message
									to them.
								</DialogDescription>
							</DialogHeader>

							<form action={returnAction} className="space-y-4">
								<Field
									label="Reason for returning this report"
									htmlFor="comments"
									hint={`Required. ${submitterOrg} will see this comment and cannot correct the report without it.`}
									errors={commentErrors}
								>
									<Textarea
										id="comments"
										name="comments"
										rows={5}
										maxLength={MAX_REVIEW_COMMENT}
										value={comment}
										onChange={(event) => setComment(event.target.value)}
										placeholder="e.g. The 52% figure does not match the attached accomplishment sheet. Restate the figure for August and confirm the tie-in count at Brgy. Darasa."
										aria-invalid={Boolean(commentErrors) || undefined}
										autoFocus
									/>
								</Field>

								<div className="text-sm">
									<p className="font-medium">What happens next</p>
									<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
										<li>
											The report goes back to {submitterOrg} as Returned, with
											your comment.
										</li>
										<li>
											They correct it and resubmit; it returns to this queue.
										</li>
										<li>
											Nothing is deleted. The return and your comment are
											recorded permanently.
										</li>
									</ul>
								</div>

								<DialogFooter>
									<Button
										type="button"
										variant="outline"
										onClick={() => setReturnOpen(false)}
										disabled={returnPending}
									>
										Keep reviewing
									</Button>
									<Button
										type="submit"
										disabled={returnPending || comment.trim() === ""}
									>
										{returnPending ? "Returning…" : "Return to " + submitterOrg}
									</Button>
								</DialogFooter>
							</form>
						</DialogContent>
					</Dialog>
					<p className="text-xs leading-normal text-muted-foreground text-pretty">
						Goes back to {submitterOrg} with a comment. They can correct it and
						resubmit.
					</p>
				</div>

				<div className="space-y-2 sm:max-w-xs sm:text-right [&_button]:w-full [&_button]:sm:w-auto">
					<Dialog open={approveOpen} onOpenChange={setApproveOpen}>
						<DialogTrigger render={<Button size="lg" disabled={pending} />}>
							Approve report
						</DialogTrigger>
						<DialogContent className="sm:max-w-md">
							<DialogHeader>
								<DialogTitle>Approve {formatPeriod(period)}?</DialogTitle>
								<DialogDescription>
									Approval is permanent. Confirm what it does before continuing.
								</DialogDescription>
							</DialogHeader>

							<form action={approveAction} className="space-y-4">
								{figures}

								<div className="text-sm">
									<p className="font-medium">What approval means</p>
									<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
										<li>
											This report becomes part of Tanauan Water District&rsquo;s
											official record of the works.
										</li>
										<li>
											It can no longer be edited — not by {submitterOrg}, not by
											an administrator, not by you.
										</li>
										<li>
											A later correction is filed as a new report, never a change
											to this one.
										</li>
										<li>Your approval is recorded against your name.</li>
									</ul>
								</div>

								<Field
									label="Note to record with the approval (optional)"
									htmlFor="approval-comments"
									hint="Kept permanently with the report. Leave blank if there is nothing to add."
									errors={approveState.fieldErrors?.comments}
								>
									<Textarea
										id="approval-comments"
										name="comments"
										rows={2}
										maxLength={MAX_REVIEW_COMMENT}
										aria-invalid={
											Boolean(approveState.fieldErrors?.comments) || undefined
										}
									/>
								</Field>

								<DialogFooter>
									<Button
										type="button"
										variant="outline"
										onClick={() => setApproveOpen(false)}
										disabled={approvePending}
									>
										Keep reviewing
									</Button>
									<Button type="submit" disabled={approvePending}>
										{approvePending ? "Approving…" : "Approve permanently"}
									</Button>
								</DialogFooter>
							</form>
						</DialogContent>
					</Dialog>
					<p className="ml-auto text-xs leading-normal text-muted-foreground text-pretty">
						Permanent. The report becomes TWD&rsquo;s official record and can no
						longer be edited.
					</p>
				</div>
			</div>
		</section>
	);
}
