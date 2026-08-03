"use client";

import { useActionState, useState } from "react";

import { Field } from "@/components/field";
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

	const figures = (
		<dl className="space-y-1">
			<div className="flex justify-between gap-4">
				<dt className="text-muted-foreground">Project</dt>
				<dd className="text-right font-medium">{projectName}</dd>
			</div>
			<div className="flex justify-between gap-4">
				<dt className="text-muted-foreground">Period</dt>
				<dd className="font-medium">{formatPeriod(period)}</dd>
			</div>
			<div className="flex justify-between gap-4">
				<dt className="text-muted-foreground">{PRIMARY_METRIC.label}</dt>
				<dd className="text-right font-mono tabular-nums">
					{formatReportValue(PRIMARY_METRIC, actual)}
					{planned && (
						<span className="text-muted-foreground">
							{" "}
							vs {formatReportValue(PRIMARY_METRIC, planned)} planned
						</span>
					)}
				</dd>
			</div>
			{varianceText && (
				<div className="flex justify-between gap-4">
					<dt className="text-muted-foreground">Variance</dt>
					<dd className="text-right font-medium">{varianceText}</dd>
				</div>
			)}
		</dl>
	);

	return (
		<section
			aria-labelledby="decision-heading"
			className="rounded-xl border bg-card p-6 shadow-xs"
		>
			<h2 id="decision-heading" className="text-base font-medium">
				Your decision
			</h2>
			<p className="mt-1 text-sm text-muted-foreground">
				Approve to accept this report into Tanauan Water District&rsquo;s official
				record, or return it to {submitterOrg} with the correction they need to
				make.
			</p>

			{formError && (
				<p
					role="alert"
					className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
				>
					{formError}
				</p>
			)}

			<div className="mt-5 flex flex-wrap items-start justify-between gap-6 border-t pt-5">
				<div className="space-y-1">
					<Dialog open={returnOpen} onOpenChange={setReturnOpen}>
						<DialogTrigger
							render={<Button variant="outline" disabled={pending} />}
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
									<ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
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
					<p className="max-w-xs text-xs text-muted-foreground">
						Goes back to {submitterOrg} with a comment. They can correct it and
						resubmit.
					</p>
				</div>

				<div className="space-y-1 text-right">
					<Dialog open={approveOpen} onOpenChange={setApproveOpen}>
						<DialogTrigger render={<Button disabled={pending} />}>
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
									<ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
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
					<p className="ml-auto max-w-xs text-xs text-muted-foreground">
						Permanent. The report becomes TWD&rsquo;s official record and can no
						longer be edited.
					</p>
				</div>
			</div>
		</section>
	);
}
