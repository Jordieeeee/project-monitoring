import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import { MetricDeltaText } from "@/components/metric-delta";
import { EncodedOnBehalfBadge } from "@/components/report-status-badge";
import { StatusPill } from "@/components/status-pill";
import { formatDate, formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { ReviewQueueRow } from "@/lib/server/review/queries";

import { LinkButton } from "../../_components/link-button";

/**
 * One table for both halves of the review screen: the queue awaiting a
 * decision and the approved record behind it. They differ only in the last two
 * columns — how long a report has waited, versus who accepted it and when.
 *
 * Text left, numbers right, one row height. This queue is the first thing the
 * General Manager sees each morning, so it has to be scannable down a column
 * rather than readable across a row.
 */
/**
 * The queue as a card list, below `md`.
 *
 * This is the GM's phone screen — the brief's "checking the queue between
 * meetings" case — so the order of the card is the order of the decision:
 * which project and period, who filed it, how far off plan it is, how long it
 * has waited, and then a full-width Review button that is impossible to miss
 * and impossible to confuse with anything else. The decision itself is never
 * taken from here; this only opens the report.
 */
export function QueueCards({
	rows,
	variant,
	caption,
}: {
	rows: ReviewQueueRow[];
	variant: "pending" | "approved";
	caption: string;
}) {
	const pending = variant === "pending";

	return (
		<RecordCardList label={caption}>
			{rows.map((row) => (
				<RecordCard
					key={row.id}
					title={row.projectName}
					subtitle={
						<>
							{formatPeriod(row.period)} · {row.location}
						</>
					}
					badges={
						row.isCorrection || (pending && row.isResubmission) ? (
							<>
								{row.isCorrection && (
									<StatusPill
										tone="quiet"
										title="The submitter declared this a correction of previously approved figures"
									>
										Correction declared
									</StatusPill>
								)}
								{pending && row.isResubmission && (
									<StatusPill
										tone="quiet"
										title="This report was returned before and has been resubmitted"
									>
										Resubmitted
									</StatusPill>
								)}
							</>
						) : undefined
					}
					fields={[
						{
							label: "Actual",
							value: (
								<span className="num font-semibold">
									{formatReportValue(PRIMARY_METRIC, row.actual)}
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
								<MetricDeltaText delta={row.variance} fallback="No baseline" />
							),
						},
						{
							label: "Filed by",
							wide: true,
							value: (
								<span className="flex flex-wrap items-center gap-1.5">
									{row.submittedByName}
									<span className="text-xs text-muted-foreground">
										{row.submittedByOrg}
									</span>
									{row.encodedOnBehalf && <EncodedOnBehalfBadge />}
								</span>
							),
						},
						{
							label: pending ? "Waiting" : "Approved",
							wide: true,
							value: pending ? (
								<span className="num">
									{row.daysWaiting === null
										? "—"
										: row.daysWaiting === 0
											? "Today"
											: `${row.daysWaiting} ${row.daysWaiting === 1 ? "day" : "days"}`}
									{row.submittedAt && (
										<span className="ml-1.5 text-xs text-muted-foreground">
											since {formatDate(row.submittedAt)}
										</span>
									)}
								</span>
							) : (
								<span className="num">
									{row.decidedAt ? formatDate(row.decidedAt) : "—"}
									{row.decidedBy && (
										<span className="ml-1.5 text-xs text-muted-foreground">
											by {row.decidedBy}
										</span>
									)}
								</span>
							),
						},
					]}
					action={
						<LinkButton
							href={pending ? `/review/${row.id}` : `/reports/${row.id}`}
							variant={pending ? "default" : "outline"}
						>
							{pending ? "Review this report" : "View report"}
						</LinkButton>
					}
				/>
			))}
		</RecordCardList>
	);
}

export function QueueTable({
	rows,
	variant,
	caption,
}: {
	rows: ReviewQueueRow[];
	variant: "pending" | "approved";
	caption: string;
}) {
	const pending = variant === "pending";

	return (
		<DataTable
			caption={caption}
			head={
				<>
					<Th>Project</Th>
					<Th>Period</Th>
					<Th>Submitted by</Th>
					<Th align="right">Actual</Th>
					<Th align="right">Planned</Th>
					<Th>Variance</Th>
					<Th>{pending ? "Waiting" : "Approved"}</Th>
					<Th>
						<span className="sr-only">Action</span>
					</Th>
				</>
			}
		>
			{rows.map((row) => (
				<tr key={row.id} className="border-b last:border-b-0">
					<RowTh>
						<span className="font-medium text-balance">{row.projectName}</span>
						<span className="mt-0.5 block text-xs text-muted-foreground">
							{row.location}
						</span>
						{(row.isCorrection || (pending && row.isResubmission)) && (
							<span className="mt-1.5 flex flex-wrap gap-1">
								{row.isCorrection && (
									<StatusPill
										tone="quiet"
										title="The submitter declared this a correction of previously approved figures"
									>
										Correction declared
									</StatusPill>
								)}
								{pending && row.isResubmission && (
									<StatusPill
										tone="quiet"
										title="This report was returned before and has been resubmitted"
									>
										Resubmitted
									</StatusPill>
								)}
							</span>
						)}
					</RowTh>

					<Td num>{formatPeriod(row.period)}</Td>

					<Td>
						<span className="block">{row.submittedByName}</span>
						<span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
							{row.submittedByOrg}
							{row.encodedOnBehalf && <EncodedOnBehalfBadge />}
						</span>
					</Td>

					{/* The figure under review is the heaviest number in the row. */}
					<Td align="right" num className="font-semibold">
						{formatReportValue(PRIMARY_METRIC, row.actual)}
					</Td>
					<Td align="right" num muted>
						{row.planned ? formatReportValue(PRIMARY_METRIC, row.planned) : "—"}
					</Td>

					<Td>
						<MetricDeltaText delta={row.variance} fallback="No baseline" />
					</Td>

					<Td muted>
						{pending ? (
							<>
								<span className="num block">
									{row.daysWaiting === null
										? "—"
										: row.daysWaiting === 0
											? "Today"
											: `${row.daysWaiting} ${row.daysWaiting === 1 ? "day" : "days"}`}
								</span>
								{row.submittedAt && (
									<span className="block text-xs">
										since{" "}
										<span className="num">{formatDate(row.submittedAt)}</span>
									</span>
								)}
							</>
						) : (
							<>
								<span className="num block">
									{row.decidedAt ? formatDate(row.decidedAt) : "—"}
								</span>
								{row.decidedBy && (
									<span className="block text-xs">by {row.decidedBy}</span>
								)}
							</>
						)}
					</Td>

					<Td align="right">
						<LinkButton
							href={pending ? `/review/${row.id}` : `/reports/${row.id}`}
							variant={pending ? "default" : "outline"}
							size="sm"
						>
							{pending ? "Review" : "View"}
						</LinkButton>
					</Td>
				</tr>
			))}
		</DataTable>
	);
}
