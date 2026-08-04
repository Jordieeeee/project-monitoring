import Link from "next/link";
import { notFound } from "next/navigation";

import { ReviewTrail } from "@/components/review-trail";
import {
	EncodedOnBehalfBadge,
	ReportStatusBadge,
} from "@/components/report-status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { REPORT_STATUS_MEANING, ROLE_LABELS } from "@/lib/constants";
import { formatDate, formatPeriod } from "@/lib/periods";
import {
	PRIMARY_METRIC,
	REPORT_FIELDS,
	formatReportValue,
	primaryMetricDelta,
	reportValuesFrom,
} from "@/lib/report-fields";
import { AttachmentList } from "@/components/attachment-list";
import { getReportAttachments } from "@/lib/server/attachments/queries";
import { getReport } from "@/lib/server/reports/queries";
import { getReviewTrail } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

import { LinkButton } from "../../_components/link-button";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { ReturnedNotice } from "../_components/returned-notice";

export const metadata = { title: "Progress report" };

export default async function ReportDetailPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const report = await getReport(id);
	if (!report) notFound();

	// Scoped to the same report: nobody reads a trail they cannot read the
	// report behind.
	const trail = await getReviewTrail(id);
	const evidence = await getReportAttachments(id);
	const values = reportValuesFrom(report);
	const delta = report.planned
		? primaryMetricDelta(values[PRIMARY_METRIC.name], report.planned)
		: null;

	return (
		<PageShell width="narrow">
			<PageHeader
				back={{ href: "/reports", label: "Progress reports" }}
				title={`${report.project.name} · ${formatPeriod(report.period)}`}
				description={report.project.location}
				actions={
					report.canEdit ? (
						<LinkButton href={`/reports/${report.id}/edit`}>
							{report.status === "RETURNED" ? "Fix and resubmit" : "Continue draft"}
						</LinkButton>
					) : null
				}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<ReportStatusBadge status={report.status} />
				{report.encodedOnBehalf && <EncodedOnBehalfBadge />}
				<span className="text-sm text-muted-foreground">
					{REPORT_STATUS_MEANING[report.status]}
				</span>
			</div>

			{report.returnComment && (
				<ReturnedNotice
					comment={report.returnComment.comment}
					actedBy={report.returnComment.actedBy}
					actedAt={report.returnComment.actedAt}
				/>
			)}

			<Card>
				<CardHeader>
					<CardTitle>Reported figures</CardTitle>
				</CardHeader>
				<CardContent className="space-y-6">
					<div className="grid gap-6 sm:grid-cols-3">
						<div className="space-y-1">
							<div className="text-xs tracking-wide text-muted-foreground uppercase">
								{PRIMARY_METRIC.label}
							</div>
							<div className="text-2xl font-medium tabular-nums">
								{formatReportValue(PRIMARY_METRIC, values[PRIMARY_METRIC.name])}
							</div>
						</div>
						<div className="space-y-1">
							<div className="text-xs tracking-wide text-muted-foreground uppercase">
								Planned this period
							</div>
							<div className="text-2xl font-medium tabular-nums">
								{report.planned
									? formatReportValue(PRIMARY_METRIC, report.planned)
									: "—"}
							</div>
						</div>
						<div className="space-y-1">
							<div className="text-xs tracking-wide text-muted-foreground uppercase">
								Variance
							</div>
							<div
								className={cn(
									"text-sm font-medium",
									delta?.state === "behind"
										? "text-status-returned-foreground"
										: "text-muted-foreground",
								)}
							>
								{delta ? delta.text : "—"}
							</div>
						</div>
					</div>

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

					{report.isCorrection && (
						<div className="rounded-lg border bg-muted/40 p-4">
							<p className="text-sm font-medium">
								Declared as a correction of approved figures
							</p>
							<p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">
								{report.correctionReason}
							</p>
						</div>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Supporting files</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<AttachmentList
						attachments={evidence.attachments}
						emptyMessage="No supporting files were attached to this report."
					/>
					{evidence.canManage && (
						<p className="text-sm text-muted-foreground">
							Attach or remove files from the{" "}
							<Link
								href={`/reports/${report.id}/edit`}
								className="rounded-sm underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								edit screen
							</Link>
							.
						</p>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Review trail</CardTitle>
				</CardHeader>
				<CardContent>
					<ReviewTrail
						entries={trail}
						emptyMessage={
							report.status === "SUBMITTED"
								? "This report is with Tanauan Water District. No decision has been recorded on it yet."
								: "No review decision has been recorded on this report yet."
						}
					/>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Record</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
						<div>
							<dt className="text-xs text-muted-foreground">Filed by</dt>
							<dd className="text-sm">
								{report.submittedBy.name} ·{" "}
								{ROLE_LABELS[report.submittedBy.role]},{" "}
								{report.submittedBy.org.name}
							</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Submitted</dt>
							<dd className="text-sm">
								{report.submittedAt
									? formatDate(report.submittedAt)
									: "Not submitted yet"}
							</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Started</dt>
							<dd className="text-sm">{formatDate(report.createdAt)}</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Last change</dt>
							<dd className="text-sm">{formatDate(report.updatedAt)}</dd>
						</div>
					</dl>
				</CardContent>
			</Card>
		</PageShell>
	);
}
