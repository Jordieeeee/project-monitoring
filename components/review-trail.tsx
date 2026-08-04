import type { ReviewActionType, UserRole } from "@prisma/client";

import { StatusPill, type PillTone } from "@/components/status-pill";
import { REVIEW_ACTION_LABELS, ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/periods";

export type ReviewTrailItem = {
	id: string;
	action: ReviewActionType;
	comments: string | null;
	actedAt: Date;
	actedBy: { name: string; role: UserRole };
};

const ACTION_TONES: Record<ReviewActionType, PillTone> = {
	APPROVE: "completed",
	RETURN: "returned",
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
		<ol className="space-y-5">
			{entries.map((entry) => (
				<li key={entry.id} className="border-l-2 border-border pl-4">
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
						<StatusPill tone={ACTION_TONES[entry.action]}>
							{REVIEW_ACTION_LABELS[entry.action]}
						</StatusPill>
						<span className="text-xs text-muted-foreground">
							{entry.actedBy.name} ({ROLE_LABELS[entry.actedBy.role]}) ·{" "}
							<span className="num">{formatDate(entry.actedAt)}</span>
						</span>
					</div>
					{entry.comments && entry.comments.trim() !== "" && (
						<blockquote className="mt-2 border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-line">
							{entry.comments}
						</blockquote>
					)}
				</li>
			))}
		</ol>
	);
}
