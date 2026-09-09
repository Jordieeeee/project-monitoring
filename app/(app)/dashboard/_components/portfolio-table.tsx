import Link from "next/link";

import { ProjectStatusBadge } from "@/app/(app)/projects/_components/project-status-badge";
import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import type { AttentionTier } from "@/lib/monitoring";
import { formatDate } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { PortfolioRow } from "@/lib/server/dashboard/queries";
import { cn } from "@/lib/utils";

import { WorkflowTag } from "./period-state-badge";
import { VarianceFigure } from "./variance-figure";

/** Why the row is where it is, said in the row itself rather than implied. */
const TIER_NOTE: Record<AttentionTier, string | null> = {
	overdue: "Nothing reported for an ended period",
	returned: "Correction requested, nothing resubmitted",
	behind: null,
	"no-data": "No approved report yet",
	"on-track": null,
};

/**
 * A 3px rule down the left edge of the row, coloured by attention tier.
 *
 * The ordering of this table is its most important property and it was
 * previously carried by row order alone — invisible to anyone who did not
 * already know the rule, and lost entirely the moment a reader's eye lands in
 * the middle of the list. The rule makes the tier boundaries legible without
 * adding a column, and it is redundant with `TIER_NOTE`, the workflow pills
 * and the variance wording, so nothing depends on seeing the colour.
 */
const TIER_RULE: Record<AttentionTier, string> = {
	overdue: "shadow-[inset_3px_0_0_0_var(--status-overdue-foreground)]",
	returned: "shadow-[inset_3px_0_0_0_var(--status-returned-foreground)]",
	behind: "shadow-[inset_3px_0_0_0_var(--status-returned-foreground)]",
	"no-data": "shadow-[inset_3px_0_0_0_var(--border)]",
	"on-track": "",
};

const TIER_FILL: Record<AttentionTier, string> = {
	overdue: "bg-status-overdue/25",
	returned: "bg-status-returned/25",
	behind: "",
	"no-data": "",
	"on-track": "",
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
/** The workflow pills, shared by both shapes so they can never diverge. */
function ReportingTags({ row }: { row: PortfolioRow }) {
	if (
		row.overdueCount === 0 &&
		row.pendingCount === 0 &&
		row.returnedCount === 0
	) {
		return <span className="text-xs text-muted-foreground">Up to date</span>;
	}
	return (
		<>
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
		</>
	);
}

/**
 * The portfolio as a card list, for widths below `md`.
 *
 * The attention ordering is the whole point of this screen, so the tier rule
 * and fill come across unchanged — a GM scrolling this on a phone between
 * meetings reads the same worst-first sequence, with the same colour rule down
 * the edge, and the same `TIER_NOTE` sentence saying why. Variance is given a
 * full-width field of its own because it is the figure the reader came for.
 */
export function PortfolioCards({ rows }: { rows: PortfolioRow[] }) {
	return (
		<RecordCardList label="Every monitored project, most in need of attention first">
			{rows.map((row) => (
				<RecordCard
					key={row.id}
					accent={TIER_RULE[row.tier]}
					fill={TIER_FILL[row.tier]}
					title={
						<Link
							href={`/dashboard/${row.id}`}
							className="rounded-sm underline-offset-4 after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
						>
							{row.name}
						</Link>
					}
					subtitle={row.location}
					badges={
						<>
							{row.status !== "ONGOING" && (
								<ProjectStatusBadge status={row.status} />
							)}
							<ReportingTags row={row} />
						</>
					}
					fields={[
						{
							label: "Actual (approved)",
							value: (
								<span className="num font-semibold">
									{row.actual
										? formatReportValue(PRIMARY_METRIC, row.actual)
										: "—"}
								</span>
							),
						},
						{
							label: "Planned",
							value: (
								<span className="num text-muted-foreground">
									{row.planned
										? formatReportValue(PRIMARY_METRIC, row.planned)
										: "—"}
								</span>
							),
						},
						{
							label: "Variance",
							wide: true,
							value: (
								<VarianceFigure
									variance={row.variance}
									fallback={row.actual ? "No baseline" : "Nothing to compare"}
								/>
							),
						},
						{
							label: "Latest approved",
							value: (
								<span className="num">
									{row.latestLabel ?? (
										<span className="text-muted-foreground">—</span>
									)}
								</span>
							),
						},
						{
							label: "Target completion",
							value: (
								<span className="num">
									{formatDate(row.targetCompletionDate)}
								</span>
							),
						},
					]}
					note={TIER_NOTE[row.tier]}
				/>
			))}
		</RecordCardList>
	);
}

export function PortfolioTable({ rows }: { rows: PortfolioRow[] }) {
	return (
		<DataTable
			caption="Every monitored project, ordered by how much attention it needs: projects with unreported periods first, then projects behind their planned baseline. Accomplishment figures are taken from approved reports only."
			head={
				<>
					<Th>Project</Th>
					<Th>Latest approved</Th>
					<Th align="right">Actual</Th>
					<Th align="right">Planned</Th>
					<Th>Variance</Th>
					<Th>Reporting</Th>
					<Th>Target completion</Th>
				</>
			}
		>
			{rows.map((row) => {
				const note = TIER_NOTE[row.tier];
				return (
					/*
					  THE WHOLE ROW OPENS THE PROJECT'S MONITORING, the same way the
					  registry's rows open the project. Two tables of projects where
					  one is row-clickable and the other is not is worse than either
					  choice made consistently. `relative` plus `after:absolute
					  after:inset-0` on the name's link — one link stretched over the
					  row, so middle-click and "open in new tab" still work.
					*/
					<tr
						key={row.id}
						className={cn(
							"relative border-b last:border-b-0",
							TIER_FILL[row.tier],
							TIER_RULE[row.tier],
						)}
					>
						<RowTh>
							<Link
								href={`/dashboard/${row.id}`}
								className="rounded-sm font-medium text-balance underline-offset-4 transition-colors duration-(--duration-fast) after:absolute after:inset-0 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								{row.name}
							</Link>
							<span className="mt-0.5 block text-xs text-muted-foreground">
								{row.location}
							</span>
							{row.status !== "ONGOING" && (
								<span className="mt-1.5 flex flex-wrap items-center gap-1">
									<ProjectStatusBadge status={row.status} />
								</span>
							)}
						</RowTh>

						<Td>
							{row.latestLabel ? (
								<span className="num">{row.latestLabel}</span>
							) : (
								<span className="text-muted-foreground">—</span>
							)}
							{note && (
								<span className="mt-0.5 block text-xs text-muted-foreground text-pretty">
									{note}
								</span>
							)}
						</Td>

						{/* The approved figure carries the row: heaviest number in it. */}
						<Td align="right" num className="font-semibold">
							{row.actual ? formatReportValue(PRIMARY_METRIC, row.actual) : "—"}
						</Td>
						<Td align="right" num muted>
							{row.planned
								? formatReportValue(PRIMARY_METRIC, row.planned)
								: "—"}
						</Td>
						<Td>
							<VarianceFigure
								variance={row.variance}
								fallback={row.actual ? "No baseline" : "Nothing to compare"}
							/>
						</Td>

						{/* Process, not performance. Tagged, never a bare figure. */}
						<Td>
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
						</Td>

						<Td>
							<span className="num">
								{formatDate(row.targetCompletionDate)}
							</span>
							{row.originalTargetCompletionDate && (
								<span className="mt-0.5 block text-xs text-muted-foreground">
									revised from{" "}
									<span className="num">
										{formatDate(row.originalTargetCompletionDate)}
									</span>
								</span>
							)}
						</Td>
					</tr>
				);
			})}
		</DataTable>
	);
}
