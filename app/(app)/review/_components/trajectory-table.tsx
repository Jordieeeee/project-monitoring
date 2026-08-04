import { DataTable, RowTh, Td, Th } from "@/components/data-table";
import { MetricDeltaText } from "@/components/metric-delta";
import { StatusPill } from "@/components/status-pill";
import { formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { ReportForReview } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

/**
 * Approved periods leading up to the one under review. A figure is only
 * meaningful against its own history: 52% on a planned 60% reads differently
 * after three periods on plan than after three periods slipping.
 *
 * The row under review is marked three ways — a tinted fill, a left rule and
 * the words "under review" — because the whole value of this table is knowing
 * at a glance which line is the one being decided.
 */
export function TrajectoryTable({
	rows,
}: {
	rows: ReportForReview["trajectory"];
}) {
	return (
		<DataTable
			caption="Approved accomplishment for earlier periods of this project, followed by the period under review"
			head={
				<>
					<Th>Period</Th>
					<Th align="right">Actual</Th>
					<Th align="right">Planned</Th>
					<Th>Variance</Th>
				</>
			}
		>
			{rows.map((row) => (
				<tr
					key={row.id}
					className={cn(
						"border-b last:border-b-0",
						row.isUnderReview &&
							"bg-status-ongoing/50 shadow-[inset_3px_0_0_0_var(--status-ongoing-foreground)]",
					)}
				>
					<RowTh className="py-2.5">
						<span className="num">{formatPeriod(row.period)}</span>
						{row.isUnderReview && (
							<StatusPill tone="ongoing" className="ml-2">
								Under review
							</StatusPill>
						)}
					</RowTh>
					<Td
						align="right"
						num
						className={cn("py-2.5", row.isUnderReview && "font-semibold")}
					>
						{formatReportValue(PRIMARY_METRIC, row.actual)}
					</Td>
					<Td align="right" num muted className="py-2.5">
						{row.planned ? formatReportValue(PRIMARY_METRIC, row.planned) : "—"}
					</Td>
					<Td className="py-2.5">
						<MetricDeltaText delta={row.variance} fallback="No baseline" />
					</Td>
				</tr>
			))}
		</DataTable>
	);
}
