import { redirect } from "next/navigation";

import {
	EncodedOnBehalfBadge,
	ReportStatusBadge,
} from "@/components/report-status-badge";
import { AttachmentList } from "@/components/attachment-list";
import { ReviewTrail } from "@/components/review-trail";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS } from "@/lib/constants";
import { formatPeso } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/periods";
import {
	formatReportValue,
	PRIMARY_METRIC,
	REPORT_FIELDS,
	reportValuesFrom,
} from "@/lib/report-fields";
import { getReportAttachments } from "@/lib/server/attachments/queries";
import { getReportForReview } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

import { PageHeader, PageShell } from "../../_components/page-shell";
import { ReviewDecision } from "../_components/review-decision";
import { TrajectoryTable } from "../_components/trajectory-table";

export const metadata = { title: "Review report" };

function Figure({
	label,
	value,
	className,
}: {
	label: string;
	value: string;
	className?: string;
}) {
	return (
		<div className="space-y-1">
			<div className="text-xs tracking-wide text-muted-foreground uppercase">
				{label}
			</div>
			<div className={cn("text-2xl font-medium tabular-nums", className)}>
				{value}
			</div>
		</div>
	);
}

export default async function ReviewReportPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const review = await getReportForReview(id);

	// Not awaiting a decision, or not the reviewer's to take. The read-only
	// record decides what this caller may see of it — including nothing.
	if (!review) redirect(`/reports/${id}`);

	const evidence = await getReportAttachments(id);

	const { report, actual, planned, variance, trajectory, history } = review;
	const values = reportValuesFrom(report);
	const project = report.project;

	return (
		<PageShell width="medium">
			<PageHeader
				back={{ href: "/review", label: "Reports awaiting review" }}
				title={`${project.name} · ${formatPeriod(report.period)}`}
				description={`${project.location} · ${project.contractor}`}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<ReportStatusBadge status={report.status} />
				{review.encodedOnBehalf && <EncodedOnBehalfBadge />}
				{review.isResubmission && (
					<span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground ring-1 ring-inset ring-border">
						Resubmitted after return
					</span>
				)}
				<span className="text-sm text-muted-foreground">
					Submitted by {report.submittedBy.name} ·{" "}
					{ROLE_LABELS[report.submittedBy.role]}, {report.submittedBy.org.name}
					{report.submittedAt && <> · {formatDate(report.submittedAt)}</>}
					{review.daysWaiting !== null && review.daysWaiting > 0 && (
						<>
							{" "}
							· waiting {review.daysWaiting}{" "}
							{review.daysWaiting === 1 ? "day" : "days"}
						</>
					)}
				</span>
			</div>

			<Card>
				<CardHeader>
					<CardTitle>{formatPeriod(report.period)} against plan</CardTitle>
				</CardHeader>
				<CardContent>
					<div className="grid gap-6 sm:grid-cols-3">
						<Figure
							label={PRIMARY_METRIC.label}
							value={formatReportValue(PRIMARY_METRIC, actual)}
						/>
						<Figure
							label="Planned this period"
							value={
								planned ? formatReportValue(PRIMARY_METRIC, planned) : "—"
							}
							className="text-muted-foreground"
						/>
						<div className="space-y-1">
							<div className="text-xs tracking-wide text-muted-foreground uppercase">
								Variance
							</div>
							<div
								className={cn(
									"text-2xl font-medium text-balance",
									variance?.state === "behind"
										? "text-status-returned-foreground"
										: variance?.state === "ahead"
											? "text-status-completed-foreground"
											: "text-foreground",
								)}
							>
								{variance
									? variance.text
									: "No planned figure for this period"}
							</div>
						</div>
					</div>
				</CardContent>
			</Card>

			{report.isCorrection && (
				<section
					aria-labelledby="correction-heading"
					className="rounded-xl border border-status-returned-foreground/30 bg-status-returned p-4 text-status-returned-foreground"
				>
					<h2 id="correction-heading" className="text-sm font-semibold">
						Declared as a correction of approved figures
					</h2>
					<p className="mt-1 text-sm">
						The submitter reported a figure below a period Tanauan Water District
						has already approved
						{review.previousApproved && (
							<>
								{" "}
								({formatPeriod(review.previousApproved.period)} at{" "}
								{formatReportValue(
									PRIMARY_METRIC,
									review.previousApproved.actual,
								)}
								)
							</>
						)}
						, and gave this reason:
					</p>
					<blockquote className="mt-2 border-l-2 border-current/30 pl-3 text-sm whitespace-pre-line">
						{report.correctionReason?.trim() || "No reason was recorded."}
					</blockquote>
				</section>
			)}

			<Card>
				<CardHeader>
					<CardTitle>What was reported</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="space-y-4">
						{REPORT_FIELDS.filter(
							(field) => field.name !== PRIMARY_METRIC.name,
						).map((field) => (
							<div key={field.name}>
								<dt className="text-xs tracking-wide text-muted-foreground uppercase">
									{field.label}
								</dt>
								<dd className="mt-1 text-sm whitespace-pre-line">
									{formatReportValue(field, values[field.name])}
								</dd>
							</div>
						))}
					</dl>
				</CardContent>
			</Card>

			{/* Evidence sits with the figures, above the decision — not behind a
			    navigation step the reviewer has to come back from. */}
			<Card>
				<CardHeader>
					<CardTitle>Supporting files</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<AttachmentList
						attachments={evidence.attachments}
						emptyMessage="South Luzon Water attached no supporting files to this report. The figures stand on their own — weigh that in your decision."
					/>
					{evidence.attachments.length > 0 && (
						<p className="text-xs text-muted-foreground">
							Files open in a new tab, so your place on this screen is kept.
						</p>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Trajectory</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<p className="text-sm text-muted-foreground">
						{trajectory.length === 1
							? "No earlier period of this project has been approved yet, so this figure has no approved history behind it."
							: "Approved periods of this project, with the period under review at the foot."}
					</p>
					<TrajectoryTable rows={trajectory} />
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Project</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
						<div>
							<dt className="text-xs text-muted-foreground">Location</dt>
							<dd className="text-sm">{project.location}</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Contractor</dt>
							<dd className="text-sm">{project.contractor}</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Contract budget</dt>
							<dd className="font-mono text-sm tabular-nums">
								{formatPeso(project.budget)}
							</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">
								Target completion
							</dt>
							<dd className="text-sm">
								{formatDate(project.targetCompletionDate)}
								{project.originalTargetCompletionDate && (
									<span className="ml-2 text-xs text-muted-foreground">
										revised from{" "}
										{formatDate(project.originalTargetCompletionDate)}
									</span>
								)}
							</dd>
						</div>
					</dl>
				</CardContent>
			</Card>

			{history.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Earlier decisions on this report</CardTitle>
					</CardHeader>
					<CardContent>
						<ReviewTrail entries={history} />
					</CardContent>
				</Card>
			)}

			<ReviewDecision
				reportId={report.id}
				projectName={project.name}
				period={report.period}
				actual={actual}
				planned={planned}
				varianceText={variance?.text ?? null}
				submitterOrg={
					review.encodedOnBehalf ? "South Luzon Water" : report.submittedBy.org.name
				}
			/>
		</PageShell>
	);
}
