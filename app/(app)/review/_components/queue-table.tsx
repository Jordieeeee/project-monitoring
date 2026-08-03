import { EncodedOnBehalfBadge } from "@/components/report-status-badge";
import { formatDate, formatPeriod } from "@/lib/periods";
import { formatReportValue, PRIMARY_METRIC } from "@/lib/report-fields";
import type { ReviewQueueRow } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

import { LinkButton } from "../../_components/link-button";

const HEAD_CELL =
	"px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase";

/** Small neutral marker, for facts that qualify a row without being a status. */
function RowTag({ children, title }: { children: string; title?: string }) {
	return (
		<span
			title={title}
			className="inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-2 text-xs font-medium whitespace-nowrap text-muted-foreground ring-1 ring-inset ring-border"
		>
			{children}
		</span>
	);
}

/** The variance, stated as a direction — never two figures to subtract. */
function Variance({ row }: { row: ReviewQueueRow }) {
	if (!row.variance) {
		return <span className="text-muted-foreground">No baseline</span>;
	}
	return (
		<span
			className={cn(
				"whitespace-nowrap",
				row.variance.state === "behind"
					? "font-medium text-status-returned-foreground"
					: "text-muted-foreground",
			)}
		>
			{row.variance.text}
		</span>
	);
}

/**
 * One table for both halves of the review screen: the queue awaiting a decision
 * and the approved record behind it. They differ only in the last two columns —
 * how long a report has waited, versus who accepted it and when.
 */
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
		<div className="overflow-x-auto rounded-xl border">
			<table className="w-full text-sm">
				<caption className="sr-only">{caption}</caption>
				<thead>
					<tr className="border-b bg-muted/40 text-left">
						<th scope="col" className={HEAD_CELL}>
							Project
						</th>
						<th scope="col" className={HEAD_CELL}>
							Period
						</th>
						<th scope="col" className={HEAD_CELL}>
							Submitted by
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
							{pending ? "Waiting" : "Approved"}
						</th>
						<th scope="col" className="px-4 py-2">
							<span className="sr-only">Action</span>
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.id} className="border-b last:border-b-0">
							<th scope="row" className="max-w-xs px-4 py-3 text-left font-normal">
								<span className="font-medium">{row.projectName}</span>
								<span className="block text-xs text-muted-foreground">
									{row.location}
								</span>
								<span className="mt-1 flex flex-wrap gap-1">
									{row.isCorrection && (
										<RowTag title="The submitter declared this a correction of previously approved figures">
											Correction declared
										</RowTag>
									)}
									{pending && row.isResubmission && (
										<RowTag title="This report was returned before and has been resubmitted">
											Resubmitted
										</RowTag>
									)}
								</span>
							</th>
							<td className="px-4 py-3 whitespace-nowrap">
								{formatPeriod(row.period)}
							</td>
							<td className="px-4 py-3">
								<span className="block">{row.submittedByName}</span>
								<span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
									{row.submittedByOrg}
									{row.encodedOnBehalf && <EncodedOnBehalfBadge />}
								</span>
							</td>
							<td className="px-4 py-3 text-right font-mono tabular-nums">
								{formatReportValue(PRIMARY_METRIC, row.actual)}
							</td>
							<td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
								{row.planned
									? formatReportValue(PRIMARY_METRIC, row.planned)
									: "—"}
							</td>
							<td className="px-4 py-3">
								<Variance row={row} />
							</td>
							<td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
								{pending ? (
									<>
										<span className="block">
											{row.daysWaiting === null
												? "—"
												: row.daysWaiting === 0
													? "Today"
													: `${row.daysWaiting} ${row.daysWaiting === 1 ? "day" : "days"}`}
										</span>
										{row.submittedAt && (
											<span className="block text-xs">
												since {formatDate(row.submittedAt)}
											</span>
										)}
									</>
								) : (
									<>
										<span className="block">
											{row.decidedAt ? formatDate(row.decidedAt) : "—"}
										</span>
										{row.decidedBy && (
											<span className="block text-xs">by {row.decidedBy}</span>
										)}
									</>
								)}
							</td>
							<td className="px-4 py-3 text-right">
								<LinkButton
									href={pending ? `/review/${row.id}` : `/reports/${row.id}`}
									variant={pending ? "default" : "outline"}
									size="sm"
								>
									{pending ? "Review" : "View"}
								</LinkButton>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
