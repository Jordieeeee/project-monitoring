import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * THE pill. Every status badge, workflow count and row tag in the app renders
 * through this one component.
 *
 * Before this existed there were six near-identical copies of the same class
 * string — project status, report status, period state, workflow tag, row tag,
 * review trail — which is exactly how a registry table and a review queue drift
 * into looking like two different products. The tone-to-token mapping lives
 * here and nowhere else.
 *
 * Two rules, both inherited from CLAUDE.md §10 and neither negotiable:
 *
 *  - The label always renders. Colour is reinforcement, never the only signal.
 *  - `neutral` carries a ring, because its fill is nearly the page colour and
 *    a pill with no edge is not a pill.
 */
export type PillTone =
	| "ongoing"
	| "completed"
	| "returned"
	| "overdue"
	| "neutral"
	| "quiet";

const TONE_CLASSES: Record<PillTone, string> = {
	ongoing: "bg-status-ongoing text-status-ongoing-foreground",
	completed: "bg-status-completed text-status-completed-foreground",
	returned: "bg-status-returned text-status-returned-foreground",
	overdue: "bg-status-overdue text-status-overdue-foreground",
	neutral:
		"bg-status-archived text-status-archived-foreground ring-1 ring-inset ring-border",
	/** For facts that qualify a row without being a status of their own. */
	quiet:
		"bg-muted text-muted-foreground ring-1 ring-inset ring-border",
};

export function StatusPill({
	tone,
	title,
	className,
	children,
}: {
	tone: PillTone;
	/** Plain-language meaning, surfaced on hover. Never the only explanation. */
	title?: string;
	className?: string;
	children: ReactNode;
}) {
	return (
		<span
			title={title}
			className={cn(
				"inline-flex h-5.5 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap",
				TONE_CLASSES[tone],
				className,
			)}
		>
			{children}
		</span>
	);
}
