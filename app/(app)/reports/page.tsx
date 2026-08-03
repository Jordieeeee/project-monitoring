import { AccessNotice } from "@/components/access-notice";
import {
	EncodedOnBehalfBadge,
	ReportStatusBadge,
} from "@/components/report-status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatPeriod } from "@/lib/periods";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { canSubmitReports, getReportInbox } from "@/lib/server/reports/queries";

import { LinkButton } from "../_components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "../projects/_components/empty-state";
import { ReturnedNotice } from "./_components/returned-notice";

export const metadata = { title: "Progress reports" };

export default async function ReportsPage() {
	const { user, today, rows, returned } = await getReportInbox();

	if (!canSubmitReports(user.role)) {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="Nothing to submit from this account"
					body={
						user.role === "GM"
							? "Progress reports are filed by South Luzon Water, or by a TWD administrator on their behalf. Reports waiting for your decision are on the review screen."
							: "Progress reports are filed by South Luzon Water, or by a TWD administrator on their behalf. Approved reports are on the review screen."
					}
					backHref="/review"
					backLabel={
						user.role === "GM" ? "Go to review" : "Go to approved reports"
					}
				/>
			</PageShell>
		);
	}

	const isAdmin = user.role === "ADMIN";
	const actionable = rows.filter((row) => row.currentPeriodIsOpen);

	return (
		<PageShell>
			<PageHeader
				title="Progress reports"
				description={
					isAdmin
						? `Encoding on behalf of South Luzon Water. Current period: ${formatPeriod(today)}.`
						: `Report progress on each project. Current period: ${formatPeriod(today)}.`
				}
				actions={
					rows.length > 0 ? (
						<LinkButton href="/reports/new">Start a report</LinkButton>
					) : null
				}
			/>

			{returned.length > 0 && (
				<section aria-labelledby="needs-attention" className="space-y-3">
					<h2 id="needs-attention" className="text-base font-medium">
						Needs your attention
					</h2>
					{returned.map(({ row, report }) => (
						<Card key={report.id} className="border-status-returned-foreground/30">
							<CardHeader>
								<CardTitle className="flex flex-wrap items-center gap-2">
									{row.project.name} · {formatPeriod(report.period)}
									<ReportStatusBadge status={report.status} />
									{report.encodedOnBehalf && <EncodedOnBehalfBadge />}
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-4">
								{report.returnComment && (
									<ReturnedNotice
										comment={report.returnComment.comment}
										actedBy={report.returnComment.actedBy}
										actedAt={report.returnComment.actedAt}
									/>
								)}
								<div className="flex flex-wrap items-center justify-between gap-3">
									<p className="text-sm text-muted-foreground">
										Reported {report.actualPercentage.toString()}
										{PRIMARY_METRIC.unit}
										{report.submittedAt
											? ` · submitted ${formatDate(report.submittedAt)}`
											: ""}
									</p>
									<LinkButton href={`/reports/${report.id}/edit`}>
										Fix and resubmit
									</LinkButton>
								</div>
							</CardContent>
						</Card>
					))}
				</section>
			)}

			{rows.length === 0 ? (
				<EmptyState title="No projects to report on yet">
					<p>
						Progress reports are filed against registered projects. Once Tanauan
						Water District registers a project and its planned baseline, it
						appears here with the period that is due.
					</p>
				</EmptyState>
			) : (
				<section aria-labelledby="projects-heading" className="space-y-3">
					<h2 id="projects-heading" className="text-base font-medium">
						Your projects
						{actionable.length > 0 && (
							<span className="ml-2 text-sm font-normal text-muted-foreground">
								{actionable.length} waiting for a report
							</span>
						)}
					</h2>

					<div className="overflow-x-auto rounded-xl border">
						<table className="w-full text-sm">
							<caption className="sr-only">
								Projects, the period currently due, and the status of its report
							</caption>
							<thead>
								<tr className="border-b bg-muted/40 text-left">
									<th
										scope="col"
										className="px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
									>
										Project
									</th>
									<th
										scope="col"
										className="px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
									>
										Current period
									</th>
									<th
										scope="col"
										className="px-4 py-2 text-right text-xs font-medium tracking-wide text-muted-foreground uppercase"
									>
										Planned
									</th>
									<th
										scope="col"
										className="px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
									>
										Status
									</th>
									<th
										scope="col"
										className="px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
									>
										Last submitted
									</th>
									<th scope="col" className="px-4 py-2">
										<span className="sr-only">Action</span>
									</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((row) => {
									const report = row.currentReport;
									const href = report
										? report.status === "DRAFT" || report.status === "RETURNED"
											? `/reports/${report.id}/edit`
											: `/reports/${report.id}`
										: `/reports/new?projectId=${row.project.id}&period=${row.currentPeriod}`;
									const label = report
										? report.status === "DRAFT"
											? "Continue draft"
											: report.status === "RETURNED"
												? "Fix and resubmit"
												: "View"
										: "Start report";

									return (
										<tr key={row.project.id} className="border-b last:border-b-0">
											<th
												scope="row"
												className="max-w-xs px-4 py-3 text-left font-normal"
											>
												<span className="font-medium">{row.project.name}</span>
												<span className="block text-xs text-muted-foreground">
													{row.project.location}
												</span>
												{row.overduePeriods.length > 0 && (
													<span className="mt-1 inline-flex items-center rounded-full bg-status-returned px-2 py-0.5 text-xs font-medium text-status-returned-foreground">
														{row.overduePeriods.length} earlier{" "}
														{row.overduePeriods.length === 1
															? "period"
															: "periods"}{" "}
														never reported
													</span>
												)}
											</th>
											<td className="px-4 py-3 whitespace-nowrap">
												{row.currentPeriod
													? formatPeriod(row.currentPeriod)
													: "—"}
											</td>
											<td className="px-4 py-3 text-right font-mono tabular-nums">
												{row.plannedForCurrentPeriod
													? `${row.plannedForCurrentPeriod}${PRIMARY_METRIC.unit}`
													: "—"}
											</td>
											<td className="px-4 py-3">
												{report ? (
													<span className="flex flex-wrap items-center gap-1.5">
														<ReportStatusBadge status={report.status} />
														{report.encodedOnBehalf && <EncodedOnBehalfBadge />}
													</span>
												) : (
													<span className="text-muted-foreground">
														Not started
													</span>
												)}
											</td>
											<td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
												{row.lastSubmittedAt
													? formatDate(row.lastSubmittedAt)
													: "Never"}
											</td>
											<td className="px-4 py-3 text-right">
												{row.currentPeriod && (
													<LinkButton
														href={href}
														variant={
															report && report.status !== "RETURNED"
																? "outline"
																: "default"
														}
														size="sm"
													>
														{label}
													</LinkButton>
												)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</section>
			)}
		</PageShell>
	);
}
