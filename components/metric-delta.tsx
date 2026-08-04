import type { primaryMetricDelta } from "@/lib/report-fields";
import { cn } from "@/lib/utils";

export type MetricDelta = NonNullable<ReturnType<typeof primaryMetricDelta>>;

/**
 * The variance between what was reported and what was planned, rendered the
 * same way on the review screen, in the review queue, in the trajectory table
 * and under the figure the submitter is typing.
 *
 * 🔴 Direction is NEVER carried by colour. The text from
 * `primaryMetricDelta` already says the word — "8.00% behind plan" — and the
 * arrow is a second non-colour cue on top of it. Roughly 8% of men have
 * red-green colour blindness and the users of this system cannot be
 * pre-screened, so colour is the third signal, not the first.
 *
 * "Behind" borrows the RETURNED token rather than the OVERDUE one: being
 * behind plan is a fact the General Manager weighs, not a process failure. The
 * dashboard's own severity scale is separate and lives in `lib/monitoring.ts`.
 */
const TONE: Record<MetricDelta["state"], string> = {
	behind: "text-status-returned-foreground",
	ahead: "text-status-completed-foreground",
	"on-plan": "text-muted-foreground",
};

/** aria-hidden — the direction is already in the text beside it. */
const GLYPH: Record<MetricDelta["state"], string> = {
	behind: "▼",
	ahead: "▲",
	"on-plan": "=",
};

export function MetricDeltaText({
	delta,
	size = "inline",
	fallback = "No planned figure for this period",
	className,
}: {
	delta: MetricDelta | null;
	/** `headline` is the answer-first line a reviewer reads from across a desk. */
	size?: "inline" | "headline";
	fallback?: string;
	className?: string;
}) {
	if (!delta) {
		return (
			<span
				className={cn(
					"text-muted-foreground text-balance",
					size === "headline" && "text-xl font-medium",
					className,
				)}
			>
				{fallback}
			</span>
		);
	}

	return (
		<span
			className={cn(
				"inline-flex items-baseline gap-1.5 whitespace-nowrap",
				TONE[delta.state],
				delta.state !== "on-plan" && "font-medium",
				size === "headline" &&
					"text-3xl leading-tight font-semibold tracking-tight",
				className,
			)}
		>
			<span
				aria-hidden="true"
				className={cn(
					"shrink-0",
					size === "headline" ? "text-2xl" : "text-[0.7em]",
				)}
			>
				{GLYPH[delta.state]}
			</span>
			{delta.text}
		</span>
	);
}
