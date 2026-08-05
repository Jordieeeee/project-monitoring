import { AccessNotice } from "@/components/access-notice";
import { DataTable, RowTh, Td, Th } from "@/components/data-table";
import {
	EncodedOnBehalfBadge,
	ReportStatusBadge,
} from "@/components/report-status-badge";
import { StatusPill } from "@/components/status-pill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { REPORT_STATUS_MEANING } from "@/lib/constants";
import { formatDate, formatPeriod } from "@/lib/periods";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { canSubmitReports, getReportInbox } from "@/lib/server/reports/queries";

import { LinkButton } from "../_components/link-button";
import {
	PageHeader,
	PageShell,
	SectionHeading,
} from "../_components/page-shell";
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
						? `Encoding on behalf of South Luzon Water. One report per project per period; ${formatPeriod(today)} is the period now due.`
						: `File one report per project for each period. ${formatPeriod(today)} is the period now due — start it, save drafts as you go, then submit it to TWD.`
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
					<SectionHeading
						id="projects-heading"
						title="Your projects"
						meta={
							actionable.length > 0
								? `${actionable.length} waiting for a report`
								: undefined
						}
					/>

					<DataTable
						caption="Projects, the period currently due, and the status of its report"
						head={
							<>
								<Th>Project</Th>
								<Th>Period due now</Th>
								<Th align="right">Planned by end of period</Th>
								<Th>Status</Th>
								<Th>Last submitted</Th>
								<Th>
									<span className="sr-only">Action</span>
								</Th>
							</>
						}
					>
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
									<tr
										key={row.project.id}
										className="border-b last:border-b-0"
									>
										<RowTh>
											<span className="font-medium text-balance">
												{row.project.name}
											</span>
											<span className="mt-0.5 block text-xs text-muted-foreground">
												{row.project.location}
											</span>
											{row.overduePeriods.length > 0 && (
												<StatusPill tone="overdue" className="mt-1.5">
													{row.overduePeriods.length} earlier{" "}
													{row.overduePeriods.length === 1
														? "period"
														: "periods"}{" "}
													never reported
												</StatusPill>
											)}
										</RowTh>
										<Td num>
											{row.currentPeriod
												? formatPeriod(row.currentPeriod)
												: "—"}
										</Td>
										<Td align="right" num>
											{row.plannedForCurrentPeriod
												? `${row.plannedForCurrentPeriod}${PRIMARY_METRIC.unit}`
												: "—"}
										</Td>
										<Td>
											{report ? (
												<>
													<span className="flex flex-wrap items-center gap-1.5">
														<ReportStatusBadge status={report.status} />
														{report.encodedOnBehalf && (
															<EncodedOnBehalfBadge />
														)}
													</span>
													{/*
													  The meaning was previously carried only by the
													  pill's `title`, which is a hover — invisible on a
													  touch screen and to a keyboard user, and never
													  seen by someone scanning the list. A status has to
													  explain itself from the screen alone, so it says
													  what the state means for the reader, in one line,
													  right under the word.
													*/}
													<span className="mt-1 block max-w-56 text-xs leading-snug text-muted-foreground text-pretty">
														{REPORT_STATUS_MEANING[report.status]}
													</span>
												</>
											) : (
												<>
													<span className="text-muted-foreground">
														Not started
													</span>
													<span className="mt-1 block max-w-56 text-xs leading-snug text-muted-foreground text-pretty">
														Nothing has been entered for this period yet.
													</span>
												</>
											)}
										</Td>
										<Td num muted>
											{row.lastSubmittedAt
												? formatDate(row.lastSubmittedAt)
												: "Never"}
										</Td>
										<Td align="right">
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
										</Td>
									</tr>
								);
							})}
					</DataTable>
				</section>
			)}
		</PageShell>
	);
}
