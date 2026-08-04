import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPeso } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC, REPORT_FIELD_MAP } from "@/lib/report-fields";
import { getProjectMonitoring } from "@/lib/server/dashboard/queries";

import { LinkButton } from "../../_components/link-button";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { ProjectStatusBadge } from "../../projects/_components/project-status-badge";
import { IssuesLog } from "../_components/issues-log";
import { PeriodTable } from "../_components/period-table";
import { WorkflowTag } from "../_components/period-state-badge";
import { SCurve, SCurvePlaceholder } from "../_components/s-curve";
import { SchedulePositionList } from "../_components/schedule-position";
import { VarianceHeadline } from "../_components/variance-figure";

export const metadata = { title: "Project monitoring" };

/**
 * One project's monitoring record: the S-curve, the period table that doubles
 * as the chart's text alternative, the schedule position and the issues SLW
 * reported.
 *
 * Same screen for TWD and for SLW. Scope decides what reaches it: an SLW user
 * cannot open an archived project, and every figure on it is an approved
 * figure regardless of who is reading.
 */
export default async function ProjectMonitoringPage({
	params,
}: {
	params: Promise<{ projectId: string }>;
}) {
	const { projectId } = await params;
	const data = await getProjectMonitoring(projectId);
	if (!data) notFound();

	const { project, curve, summary, schedules, issues, hasBaseline, user } = data;
	/** Something to draw: at least a baseline or at least one approved figure. */
	const canPlot = curve.length > 0 && (hasBaseline || summary.approvedCount > 0);

	return (
		<PageShell>
			<PageHeader
				back={{ href: "/dashboard", label: "Back to monitoring" }}
				title={project.name}
				description={`${project.location} · ${project.contractor}`}
				actions={
					<LinkButton href={`/projects/${project.id}`} variant="outline">
						Project record
					</LinkButton>
				}
			/>

			{/* Answer first: on plan or behind, in words, before any table. */}
			<Card>
				<CardContent className="space-y-4 pt-6">
					<div className="flex flex-wrap items-start justify-between gap-4">
						<div className="space-y-1">
							<p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
								{summary.latest
									? `Latest approved period · ${summary.latest.label}`
									: "Latest approved period"}
							</p>
							<VarianceHeadline variance={summary.variance} />
							{summary.latest && (
								<p className="text-sm text-muted-foreground">
									<span className="font-mono tabular-nums">
										{formatReportValue(PRIMARY_METRIC, summary.latest.actual)}
									</span>{" "}
									approved against a planned{" "}
									<span className="font-mono tabular-nums">
										{summary.latest.planned
											? formatReportValue(PRIMARY_METRIC, summary.latest.planned)
											: "—"}
									</span>{" "}
									for {summary.latest.label}.
								</p>
							)}
						</div>
						<ProjectStatusBadge status={project.status} />
					</div>

					{/* Process, kept visibly apart from the figure above it. */}
					<div className="flex flex-wrap items-center gap-2 border-t pt-4">
						<span className="text-xs text-muted-foreground">Reporting:</span>
						{summary.overduePeriods.length > 0 && (
							<WorkflowTag tone="overdue">
								{summary.overduePeriods.length === 1
									? "1 period overdue"
									: `${summary.overduePeriods.length} periods overdue`}
							</WorkflowTag>
						)}
						{summary.pendingPeriods.length > 0 && (
							<WorkflowTag tone="pending">
								{summary.pendingPeriods.length === 1
									? "1 period awaiting review"
									: `${summary.pendingPeriods.length} periods awaiting review`}
							</WorkflowTag>
						)}
						{summary.returnedPeriods.length > 0 && (
							<WorkflowTag tone="returned">
								{summary.returnedPeriods.length === 1
									? "1 period returned"
									: `${summary.returnedPeriods.length} periods returned`}
								{summary.oldestReturn && (
									<>
										{" "}
										· waiting {summary.oldestReturn.days}{" "}
										{summary.oldestReturn.days === 1 ? "day" : "days"}
									</>
								)}
							</WorkflowTag>
						)}
						{summary.overduePeriods.length === 0 &&
							summary.pendingPeriods.length === 0 &&
							summary.returnedPeriods.length === 0 && (
								<WorkflowTag tone="neutral">Nothing outstanding</WorkflowTag>
							)}
						<span className="text-xs text-muted-foreground">
							— process state, not progress figures.
						</span>
					</div>

					{summary.overduePeriods.length > 0 && (
						<p className="text-sm text-status-overdue-foreground text-pretty">
							No report has been submitted for{" "}
							{summary.overduePeriods.map(formatPeriod).join(", ")}. Those
							periods have ended.
						</p>
					)}

					{/*
					  Silence after a correction was asked for. Stated in its own
					  sentence, because a returned report is not the same failure as a
					  period nobody reported: TWD read this one and said what was wrong.
					*/}
					{summary.oldestReturn && (
						<p className="text-sm text-status-returned-foreground text-pretty">
							Tanauan Water District returned{" "}
							{summary.returnedPeriods.map(formatPeriod).join(", ")} for
							correction. The longest,{" "}
							{formatPeriod(summary.oldestReturn.period)}, was returned on{" "}
							<span className="font-mono tabular-nums">
								{formatDate(summary.oldestReturn.returnedAt)}
							</span>{" "}
							and has been waiting {summary.oldestReturn.days}{" "}
							{summary.oldestReturn.days === 1 ? "day" : "days"}
							{summary.staleReturnCount > 0 && " — long enough to put the next period at risk"}
							.
						</p>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Planned versus actual accomplishment</CardTitle>
				</CardHeader>
				<CardContent className="space-y-6">
					{canPlot ? (
						<SCurve
							points={curve}
							targetCompletionDate={project.targetCompletionDate}
							originalTargetCompletionDate={project.originalTargetCompletionDate}
						/>
					) : (
						<SCurvePlaceholder
							hasBaseline={hasBaseline}
							approvedCount={summary.approvedCount}
							canSubmit={user.role === "SLW_SUBMITTER" || user.role === "ADMIN"}
						/>
					)}

					{curve.length > 0 && <PeriodTable points={curve} />}
				</CardContent>
			</Card>

			<div className="grid gap-6 lg:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle>Schedule</CardTitle>
					</CardHeader>
					<CardContent className="space-y-4">
						<SchedulePositionList schedules={schedules} />
						{project.datesRevised && (
							<p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground text-pretty">
								This project&rsquo;s dates were revised. The original schedule is
								shown alongside the current one so the board can read progress
								against both.
							</p>
						)}
						<dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
							<div>
								<dt className="text-xs text-muted-foreground">Contract budget</dt>
								<dd className="font-mono tabular-nums">
									{formatPeso(project.budget)}
								</dd>
							</div>
							<div>
								<dt className="text-xs text-muted-foreground">Contractor</dt>
								<dd>{project.contractor}</dd>
							</div>
							<div>
								<dt className="text-xs text-muted-foreground">Start</dt>
								<dd className="font-mono tabular-nums">
									{formatDate(project.startDate)}
								</dd>
							</div>
							<div>
								<dt className="text-xs text-muted-foreground">
									Target completion
								</dt>
								<dd className="font-mono tabular-nums">
									{formatDate(project.targetCompletionDate)}
								</dd>
							</div>
						</dl>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>
							{REPORT_FIELD_MAP.issues.label} reported
						</CardTitle>
					</CardHeader>
					<CardContent>
						<IssuesLog issues={issues} />
					</CardContent>
				</Card>
			</div>
		</PageShell>
	);
}
