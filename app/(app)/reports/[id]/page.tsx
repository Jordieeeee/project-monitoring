import Link from "next/link";
import { notFound } from "next/navigation";

import { SlwAttribution } from "@/components/brand";
import { MetricDeltaText } from "@/components/metric-delta";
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
					{/*
					  Same hierarchy as the review screen: the verdict first, then the
					  two figures it rests on, reported heavier than planned. The
					  submitter and the General Manager must never be looking at two
					  differently-shaped versions of one report.
					*/}
					<MetricDeltaText
						delta={delta}
						size="headline"
						fallback="No planned figure for this period, so there is nothing to compare against."
					/>

					<div className="grid gap-6 border-t pt-5 sm:grid-cols-2 sm:gap-10">
						<div className="space-y-1.5">
							<div className="eyebrow">{PRIMARY_METRIC.label} reported</div>
							<div className="num text-4xl leading-none font-semibold tracking-tight">
								{formatReportValue(PRIMARY_METRIC, values[PRIMARY_METRIC.name])}
							</div>
						</div>
						<div className="space-y-1.5">
							<div className="eyebrow">Planned this period</div>
							<div className="num text-2xl leading-none font-medium text-muted-foreground">
								{report.planned
									? formatReportValue(PRIMARY_METRIC, report.planned)
									: "—"}
							</div>
						</div>
					</div>

					<dl className="space-y-5 border-t pt-5">
						{REPORT_FIELDS.filter(
							(field) => field.name !== PRIMARY_METRIC.name,
						).map((field) => (
							<div key={field.name}>
								<dt className="eyebrow">{field.label}</dt>
								<dd className="mt-1.5 max-w-prose text-sm leading-relaxed whitespace-pre-line text-pretty">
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
					<CardTitle>Who filed this, and when</CardTitle>
				</CardHeader>
				<CardContent className="space-y-5">
					{/*
					  SLW as the SUBJECT of the record — the one context its mark
					  belongs in. Withheld when a TWD administrator encoded the report
					  on SLW's behalf, because the artwork would claim SLW filed it.
					*/}
					{report.submittedBy.org.type === "SLW" && !report.encodedOnBehalf && (
						<SlwAttribution>
							Filed by{" "}
							<span className="font-medium">{report.submittedBy.name}</span>,{" "}
							{ROLE_LABELS[report.submittedBy.role]} at{" "}
							{report.submittedBy.org.name}.
						</SlwAttribution>
					)}
					<dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
						<div>
							<dt className="eyebrow">Filed by</dt>
							<dd className="mt-1 text-sm">
								{report.submittedBy.name} ·{" "}
								{ROLE_LABELS[report.submittedBy.role]},{" "}
								{report.submittedBy.org.name}
							</dd>
						</div>
						<div>
							<dt className="eyebrow">Submitted</dt>
							<dd className="mt-1 text-sm">
								{report.submittedAt ? (
									<span className="num">{formatDate(report.submittedAt)}</span>
								) : (
									"Not submitted yet"
								)}
							</dd>
						</div>
						<div>
							<dt className="eyebrow">Started</dt>
							<dd className="num mt-1 text-sm">
								{formatDate(report.createdAt)}
							</dd>
						</div>
						<div>
							<dt className="eyebrow">Last change</dt>
							<dd className="num mt-1 text-sm">
								{formatDate(report.updatedAt)}
							</dd>
						</div>
					</dl>
				</CardContent>
			</Card>
		</PageShell>
	);
}
