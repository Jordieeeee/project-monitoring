import Link from "next/link";

import type { CurvePoint } from "@/lib/monitoring";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import { cn } from "@/lib/utils";

import { PeriodStateBadge } from "./period-state-badge";
import { VarianceFigure } from "./variance-figure";

const HEAD_CELL =
	"px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase";

/**
 * Every period plotted on the S-curve, as figures.
 *
 * This table IS the chart's text alternative: same rows, same order, same
 * numbers, reachable by keyboard and announced by its caption. A period with no
 * approved report shows an em dash under Actual — the gap is stated, not filled
 * in — and its status column says why.
 */
export function PeriodTable({ points }: { points: CurvePoint[] }) {
	return (
		<div className="overflow-x-auto rounded-xl border">
			<table className="w-full text-sm">
				<caption className="sr-only">
					Planned and approved actual accomplishment for every reporting period
					of this project, with the variance and the reporting status of each
					period. This table lists the same figures as the chart above it.
				</caption>
				<thead>
					<tr className="border-b bg-muted/40 text-left">
						<th scope="col" className={HEAD_CELL}>
							Period
						</th>
						<th scope="col" className={cn(HEAD_CELL, "text-right")}>
							Planned
						</th>
						<th scope="col" className={cn(HEAD_CELL, "text-right")}>
							Actual (approved)
						</th>
						<th scope="col" className={HEAD_CELL}>
							Variance
						</th>
						<th scope="col" className={HEAD_CELL}>
							Status
						</th>
						<th scope="col" className="px-4 py-2">
							<span className="sr-only">Report</span>
						</th>
					</tr>
				</thead>
				<tbody>
					{points.map((point) => (
						<tr
							key={point.period}
							className={cn(
								"border-b last:border-b-0",
								point.state === "OVERDUE" && "bg-status-overdue/40",
							)}
						>
							<th scope="row" className="px-4 py-2.5 text-left font-normal">
								<span className="font-mono tabular-nums">{point.label}</span>
								{point.outsideSchedule && (
									<span className="ml-2 text-xs text-muted-foreground">
										outside schedule
									</span>
								)}
							</th>
							<td className="px-4 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
								{point.planned
									? formatReportValue(PRIMARY_METRIC, point.planned)
									: "—"}
							</td>
							<td className="px-4 py-2.5 text-right font-mono tabular-nums">
								{point.actual ? (
									formatReportValue(PRIMARY_METRIC, point.actual)
								) : (
									<span className="text-muted-foreground" title="No approved report for this period">
										—
									</span>
								)}
							</td>
							<td className="px-4 py-2.5">
								<VarianceFigure
									variance={point.variance}
									fallback={point.actual ? "No baseline" : "—"}
								/>
							</td>
							<td className="px-4 py-2.5">
								<PeriodStateBadge state={point.state} />
								{/* Aging belongs beside the state, not hidden in a tooltip. */}
								{point.daysSinceReturn !== null && (
									<span
										className={cn(
											"mt-0.5 block text-xs",
											point.returnIsStale
												? "font-medium text-status-returned-foreground"
												: "text-muted-foreground",
										)}
									>
										waiting {point.daysSinceReturn}{" "}
										{point.daysSinceReturn === 1 ? "day" : "days"}
									</span>
								)}
							</td>
							<td className="px-4 py-2.5 text-right">
								{point.reportId ? (
									<Link
										href={`/reports/${point.reportId}`}
										className="rounded-sm text-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									>
										View report
										<span className="sr-only"> for {point.label}</span>
									</Link>
								) : null}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
