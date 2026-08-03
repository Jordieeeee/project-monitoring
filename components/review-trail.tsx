import type { ReviewActionType, UserRole } from "@prisma/client";

import { REVIEW_ACTION_LABELS, ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/periods";
import { cn } from "@/lib/utils";

export type ReviewTrailItem = {
	id: string;
	action: ReviewActionType;
	comments: string | null;
	actedAt: Date;
	actedBy: { name: string; role: UserRole };
};

const ACTION_CLASSES: Record<ReviewActionType, string> = {
	APPROVE: "bg-status-completed text-status-completed-foreground",
	RETURN: "bg-status-returned text-status-returned-foreground",
};

/**
 * Every decision taken on one report, oldest first. Append-only: a mis-click is
 * corrected by a later action, never by editing this list. Shown to whoever can
 * read the report — the submitter included, since the return comments are
 * addressed to them.
 */
export function ReviewTrail({
	entries,
	emptyMessage = "No review decision has been recorded on this report yet.",
}: {
	entries: ReviewTrailItem[];
	emptyMessage?: string;
}) {
	if (entries.length === 0) {
		return <p className="text-sm text-muted-foreground">{emptyMessage}</p>;
	}

	return (
		<ol className="space-y-4">
			{entries.map((entry) => (
				<li key={entry.id} className="border-l-2 border-border pl-4">
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span
							className={cn(
								"inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap",
								ACTION_CLASSES[entry.action],
							)}
						>
							{REVIEW_ACTION_LABELS[entry.action]}
						</span>
						<span className="text-xs text-muted-foreground">
							{entry.actedBy.name} ({ROLE_LABELS[entry.actedBy.role]}) ·{" "}
							{formatDate(entry.actedAt)}
						</span>
					</div>
					{entry.comments && entry.comments.trim() !== "" && (
						<blockquote className="mt-2 border-l-2 border-border pl-3 text-sm whitespace-pre-line">
							{entry.comments}
						</blockquote>
					)}
				</li>
			))}
		</ol>
	);
}
