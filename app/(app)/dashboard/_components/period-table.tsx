import Link from "next/link";

import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import type { CurvePoint } from "@/lib/monitoring";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import { cn } from "@/lib/utils";

import { LinkButton } from "../../_components/link-button";
import { PeriodStateBadge } from "./period-state-badge";
import { VarianceFigure } from "./variance-figure";

/**
 * Every period plotted on the S-curve, as figures.
 *
 * This table IS the chart's text alternative: same rows, same order, same
 * numbers, reachable by keyboard and announced by its caption. A period with no
 * approved report shows an em dash under Actual — the gap is stated, not filled
 * in — and its status column says why.
 */
export function PeriodTable({ points }: { points: CurvePoint[] }) {
	/*
	  YOU ARE HERE. A period has ended iff it is before the current one, so the
	  first period that has not ended is the one being reported on now. In a
	  schedule twenty-four rows long, that row is the reader's anchor: above it
	  is record, below it is plan. Derived here for display only — no query and
	  no rule depends on it — and marked with the selected-surface tint plus the
	  words "current period", never by colour alone. When the whole schedule is
	  in the past, nothing is marked.
	*/
	const currentIndex = points.findIndex((point) => !point.hasEnded);

	return (
		<>
		{/*
		  Below `md` the period history is a card list. This table is the
		  S-curve's text alternative, so it is the one table in the product that
		  absolutely must stay readable at 375px — the chart above it is harder
		  to read on a phone, not easier.
		*/}
		<RecordCardList label="Planned and approved actual accomplishment for every reporting period of this project">
			{points.map((point, index) => (
				<RecordCard
					key={point.period}
					accent={
						point.state === "OVERDUE"
							? "shadow-[inset_3px_0_0_0_var(--status-overdue-foreground)]"
							: index === currentIndex
								? "shadow-[inset_3px_0_0_0_var(--ring)]"
								: undefined
					}
					fill={point.state === "OVERDUE" ? "bg-status-overdue/25" : undefined}
					title={
						<span className="flex flex-wrap items-center gap-2">
							<span className="num">{point.label}</span>
							{index === currentIndex && point.state !== "OVERDUE" && (
								<span className="text-xs font-medium">current period</span>
							)}
							{point.outsideSchedule && (
								<span className="text-xs font-normal text-muted-foreground">
									outside schedule
								</span>
							)}
						</span>
					}
					badges={<PeriodStateBadge state={point.state} />}
					fields={[
						{
							label: "Planned",
							value: (
								<span className="num text-muted-foreground">
									{point.planned
										? formatReportValue(PRIMARY_METRIC, point.planned)
										: "—"}
								</span>
							),
						},
						{
							label: "Actual (approved)",
							value: point.actual ? (
								<span className="num font-semibold">
									{formatReportValue(PRIMARY_METRIC, point.actual)}
								</span>
							) : (
								<span className="num text-muted-foreground">—</span>
							),
						},
						{
							label: "Variance",
							wide: true,
							value: (
								<VarianceFigure
									variance={point.variance}
									fallback={point.actual ? "No baseline" : "—"}
								/>
							),
						},
					]}
					note={
						point.daysSinceReturn !== null ? (
							<span
								className={
									point.returnIsStale
										? "font-medium text-status-returned-foreground"
										: undefined
								}
							>
								Returned {point.daysSinceReturn}{" "}
								{point.daysSinceReturn === 1 ? "day" : "days"} ago, not yet
								resubmitted.
							</span>
						) : undefined
					}
					action={
						point.reportId ? (
							<LinkButton
								href={`/reports/${point.reportId}`}
								variant="outline"
								size="sm"
							>
								View {point.label} report
							</LinkButton>
						) : undefined
					}
				/>
			))}
		</RecordCardList>
		<DataTable
			caption="Planned and approved actual accomplishment for every reporting period of this project, with the variance and the reporting status of each period. This table lists the same figures as the chart above it."
			head={
				<>
					<Th>Period</Th>
					<Th align="right">Planned</Th>
					<Th align="right">Actual (approved)</Th>
					<Th>Variance</Th>
					<Th>Status</Th>
					<Th>
						<span className="sr-only">Report</span>
					</Th>
				</>
			}
		>
			{points.map((point, index) => (
				<tr
					key={point.period}
					className={cn(
						"border-b last:border-b-0",
						// Overdue outranks "current": a period that ended with nothing
						// submitted is the more urgent thing to say about the row.
						point.state === "OVERDUE"
							? "bg-status-overdue/30 shadow-[inset_3px_0_0_0_var(--status-overdue-foreground)]"
							: index === currentIndex &&
								"bg-surface-selected shadow-[inset_3px_0_0_0_var(--ring)]",
					)}
				>
					<RowTh className="py-2.5 align-middle">
						<span className="num">{point.label}</span>
						{index === currentIndex && point.state !== "OVERDUE" && (
							<span className="ml-2 text-xs font-medium">current period</span>
						)}
						{point.outsideSchedule && (
							<span className="ml-2 text-xs text-muted-foreground">
								outside schedule
							</span>
						)}
					</RowTh>
					<Td align="right" num muted className="py-2.5 align-middle">
						{point.planned
							? formatReportValue(PRIMARY_METRIC, point.planned)
							: "—"}
					</Td>
					<Td
						align="right"
						num
						className={cn("py-2.5 align-middle", point.actual && "font-semibold")}
					>
						{point.actual ? (
							formatReportValue(PRIMARY_METRIC, point.actual)
						) : (
							<span
								className="font-normal text-muted-foreground"
								title="No approved report for this period"
							>
								—
							</span>
						)}
					</Td>
					<Td className="py-2.5 align-middle">
						<VarianceFigure
							variance={point.variance}
							fallback={point.actual ? "No baseline" : "—"}
						/>
					</Td>
					<Td className="py-2.5 align-middle">
						<PeriodStateBadge state={point.state} />
						{/* Aging belongs beside the state, not hidden in a tooltip. */}
						{point.daysSinceReturn !== null && (
							<span
								className={cn(
									"mt-1 block text-xs",
									point.returnIsStale
										? "font-medium text-status-returned-foreground"
										: "text-muted-foreground",
								)}
							>
								waiting {point.daysSinceReturn}{" "}
								{point.daysSinceReturn === 1 ? "day" : "days"}
							</span>
						)}
					</Td>
					<Td align="right" className="py-2.5 align-middle">
						{point.reportId ? (
							<Link
								href={`/reports/${point.reportId}`}
								className="rounded-sm text-sm underline-offset-4 transition-colors duration-(--duration-fast) hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								View report
								<span className="sr-only"> for {point.label}</span>
							</Link>
						) : null}
					</Td>
				</tr>
			))}
		</DataTable>
		</>
	);
}
