import Link from "next/link";

import { ProjectStatusBadge } from "@/app/(app)/projects/_components/project-status-badge";
import type { AttentionTier } from "@/lib/monitoring";
import { formatDate } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { PortfolioRow } from "@/lib/server/dashboard/queries";
import { cn } from "@/lib/utils";

import { WorkflowTag } from "./period-state-badge";
import { VarianceFigure } from "./variance-figure";

const HEAD_CELL =
	"px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase";

/** Why the row is where it is, said in the row itself rather than implied. */
const TIER_NOTE: Record<AttentionTier, string | null> = {
	overdue: "Nothing reported for an ended period",
	returned: "Correction requested, nothing resubmitted",
	behind: null,
	"no-data": "No approved report yet",
	"on-track": null,
};

function pluralPeriods(count: number): string {
	return count === 1 ? "1 period" : `${count} periods`;
}

/** "31 days" — the wait, never a bare number in a numeric column. */
function waited(days: number): string {
	if (days === 0) return "today";
	return `${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * The portfolio, worst first.
 *
 * Every figure in this table comes from an APPROVED report. The workflow
 * counts — overdue, awaiting review, returned — are rendered as tagged pills in
 * their own column, never as bare numbers in a numeric column, so "2 overdue"
 * cannot be misread as an accomplishment figure.
 */
export function PortfolioTable({ rows }: { rows: PortfolioRow[] }) {
	return (
		<div className="overflow-x-auto rounded-xl border">
			<table className="w-full text-sm">
				<caption className="sr-only">
					Every monitored project, ordered by how much attention it needs:
					projects with unreported periods first, then projects behind their
					planned baseline. Accomplishment figures are taken from approved
					reports only.
				</caption>
				<thead>
					<tr className="border-b bg-muted/40 text-left">
						<th scope="col" className={HEAD_CELL}>
							Project
						</th>
						<th scope="col" className={HEAD_CELL}>
							Latest approved
						</th>
						<th scope="col" className={cn(HEAD_CELL, "text-right")}>
							Actual
						</th>
						<th scope="col" className={cn(HEAD_CELL, "text-right")}>
							Planned
						</th>
						<th scope="col" className={HEAD_CELL}>
							Variance
						</th>
						<th scope="col" className={HEAD_CELL}>
							Reporting
						</th>
						<th scope="col" className={HEAD_CELL}>
							Target completion
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => {
						const note = TIER_NOTE[row.tier];
						return (
							<tr
								key={row.id}
								className={cn(
									"border-b last:border-b-0",
									row.overdueCount > 0 && "bg-status-overdue/25",
									row.overdueCount === 0 &&
										row.returnedCount > 0 &&
										"bg-status-returned/25",
								)}
							>
								<th
									scope="row"
									className="max-w-xs px-4 py-3 text-left font-normal"
								>
									<Link
										href={`/dashboard/${row.id}`}
										className="rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									>
										{row.name}
									</Link>
									<span className="block text-xs text-muted-foreground">
										{row.location}
									</span>
									<span className="mt-1 flex flex-wrap items-center gap-1">
										{row.status !== "ONGOING" && (
											<ProjectStatusBadge status={row.status} />
										)}
									</span>
								</th>

								<td className="px-4 py-3 whitespace-nowrap">
									{row.latestLabel ? (
										<span className="font-mono tabular-nums">
											{row.latestLabel}
										</span>
									) : (
										<span className="text-muted-foreground">—</span>
									)}
									{note && (
										<span className="block text-xs text-muted-foreground">
											{note}
										</span>
									)}
								</td>

								<td className="px-4 py-3 text-right font-mono tabular-nums">
									{row.actual
										? formatReportValue(PRIMARY_METRIC, row.actual)
										: "—"}
								</td>
								<td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
									{row.planned
										? formatReportValue(PRIMARY_METRIC, row.planned)
										: "—"}
								</td>
								<td className="px-4 py-3">
									<VarianceFigure
										variance={row.variance}
										fallback={row.actual ? "No baseline" : "Nothing to compare"}
									/>
								</td>

								{/* Process, not performance. Tagged, never a bare figure. */}
								<td className="px-4 py-3">
									<span className="flex flex-wrap gap-1">
										{row.overdueCount > 0 && (
											<WorkflowTag tone="overdue">
												{pluralPeriods(row.overdueCount)} overdue
											</WorkflowTag>
										)}
										{row.pendingCount > 0 && (
											<WorkflowTag tone="pending">
												{pluralPeriods(row.pendingCount)} awaiting review
											</WorkflowTag>
										)}
										{row.returnedCount > 0 && (
											<WorkflowTag tone="returned">
												{pluralPeriods(row.returnedCount)} returned
												{row.returnAgeDays !== null && (
													<> · waiting {waited(row.returnAgeDays)}</>
												)}
											</WorkflowTag>
										)}
										{row.overdueCount === 0 &&
											row.pendingCount === 0 &&
											row.returnedCount === 0 && (
												<span className="text-xs text-muted-foreground">
													Up to date
												</span>
											)}
									</span>
								</td>

								<td className="px-4 py-3 whitespace-nowrap">
									<span className="font-mono tabular-nums">
										{formatDate(row.targetCompletionDate)}
									</span>
									{row.originalTargetCompletionDate && (
										<span className="block text-xs text-muted-foreground">
											revised from{" "}
											<span className="font-mono tabular-nums">
												{formatDate(row.originalTargetCompletionDate)}
											</span>
										</span>
									)}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
