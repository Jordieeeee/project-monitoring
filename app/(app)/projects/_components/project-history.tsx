import Link from "next/link";
import type { UserRole } from "@prisma/client";

import {
	activityLabel,
	PROJECT_FIELD_LABELS,
	ROLE_LABELS,
} from "@/lib/constants";
import { formatPeso } from "@/lib/money";
import { formatDate, formatDateTime, toUtcDate } from "@/lib/periods";

type Entry = {
	id: string;
	action: string;
  entityType?: string;
  entityId?: string;
	details: unknown;
	createdAt: Date;
	user: { name: string; role: UserRole };
};

function isChange(value: unknown): value is { from: string; to: string } {
	return (
		typeof value === "object" &&
		value !== null &&
		"from" in value &&
		"to" in value
	);
}

/** Render a stored value in the same format the screens use. */
function formatValue(field: string, value: string): string {
	if (field === "budget") return formatPeso(value);
	if (field === "startDate" || field === "targetCompletionDate") {
		const parsed = toUtcDate(value);
		return parsed ? formatDate(parsed) : value;
	}
	if (field === "status") {
		return value.charAt(0) + value.slice(1).toLowerCase();
	}
	return value;
}

function changeLines(details: unknown): { field: string; text: string }[] {
	if (typeof details !== "object" || details === null) return [];
	return Object.entries(details as Record<string, unknown>)
		.filter(([, value]) => isChange(value))
		.map(([field, value]) => {
			const change = value as { from: string; to: string };
			return {
				field,
				text: `${formatValue(field, String(change.from))} → ${formatValue(field, String(change.to))}`,
			};
		});
}

function creationSummary(details: unknown): string | null {
	if (typeof details !== "object" || details === null) return null;
	const record = details as Record<string, unknown>;
	if (typeof record.periods !== "number") return null;
	return `Baseline set for ${record.periods} reporting ${record.periods === 1 ? "period" : "periods"}`;
}

/**
 * The project's audit trail. Every row here is an `activity_logs` entry
 * written in the same transaction as the change it describes.
 */
export function ProjectHistory({ entries }: { entries: Entry[] }) {
	if (entries.length === 0) {
		return (
			<p className="text-sm text-muted-foreground">
				No changes recorded since this project was registered.
			</p>
		);
	}

	return (
		<ol className="space-y-4">
			{entries.map((entry) => {
				const lines = changeLines(entry.details);
				const summary = creationSummary(entry.details);
				return (
					<li
						key={entry.id}
						className="border-l-2 border-border pl-4 text-sm first:border-foreground/30"
					>
						<div className="flex flex-wrap items-baseline gap-x-2">
							<span className="font-medium">
								{activityLabel(entry.action)}
							</span>
							<span className="text-xs text-muted-foreground">
								{formatDateTime(entry.createdAt)} · {entry.user.name} (
								{ROLE_LABELS[entry.user.role]})
							</span>
							{/* Old progress reports have their own read-only page. Files have none
							    since 2026-11-20 (the file page was removed): this log is shown in the
							    file's own project drawer, so a link would only lead back here. */}
							{entry.entityType && entry.entityId && ["ProgressReport", "Report"].includes(entry.entityType) && (
								<Link
									href={`/history/reports/${encodeURIComponent(entry.entityId)}`}
									className="text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-3 focus-visible:outline-ring"
								>
									Open record
								</Link>
							)}
						</div>

						{summary && (
							<p className="mt-1 text-muted-foreground">{summary}</p>
						)}
						{lines.length > 0 && (
							<dl className="mt-1 space-y-0.5">
								{lines.map((line) => (
									<div key={line.field} className="flex flex-wrap gap-x-2">
										<dt className="text-muted-foreground">
											{PROJECT_FIELD_LABELS[line.field] ?? line.field}:
										</dt>
										<dd className="font-mono text-xs tabular-nums">
											{line.text}
										</dd>
									</div>
								))}
							</dl>
						)}
					</li>
				);
			})}
		</ol>
	);
}
