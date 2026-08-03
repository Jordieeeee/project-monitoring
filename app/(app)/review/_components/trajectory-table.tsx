import { formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { ReportForReview } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

const HEAD_CELL =
	"px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase";

/**
 * Approved periods leading up to the one under review. A figure is only
 * meaningful against its own history: 52% on a planned 60% reads differently
 * after three periods on plan than after three periods slipping.
 */
export function TrajectoryTable({
	rows,
}: {
	rows: ReportForReview["trajectory"];
}) {
	return (
		<div className="overflow-x-auto rounded-lg border">
			<table className="w-full text-sm">
				<caption className="sr-only">
					Approved accomplishment for earlier periods of this project, followed
					by the period under review
				</caption>
				<thead>
					<tr className="border-b bg-muted/40 text-left">
						<th scope="col" className={HEAD_CELL}>
							Period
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
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr
							key={row.id}
							className={cn(
								"border-b last:border-b-0",
								row.isUnderReview && "bg-status-ongoing/40",
							)}
						>
							<th scope="row" className="px-3 py-2 text-left font-normal">
								{formatPeriod(row.period)}
								{row.isUnderReview && (
									<span className="ml-2 text-xs font-medium text-status-ongoing-foreground">
										under review
									</span>
								)}
							</th>
							<td className="px-3 py-2 text-right font-mono tabular-nums">
								{formatReportValue(PRIMARY_METRIC, row.actual)}
							</td>
							<td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
								{row.planned
									? formatReportValue(PRIMARY_METRIC, row.planned)
									: "—"}
							</td>
							<td
								className={cn(
									"px-3 py-2 whitespace-nowrap",
									row.variance?.state === "behind"
										? "font-medium text-status-returned-foreground"
										: "text-muted-foreground",
								)}
							>
								{row.variance ? row.variance.text : "No baseline"}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
