import type { Variance } from "@/lib/monitoring";
import { cn } from "@/lib/utils";

/**
 * Variance as words and direction — "8.00% behind plan" — never a pair of
 * figures the reader has to subtract. The wording comes from the server; this
 * only decides how loudly to say it.
 *
 * 🔴 Direction is NEVER carried by colour. The word is in the text, the arrow
 * is a second non-colour cue, and the tone is the third. Roughly 8% of men
 * have red-green colour blindness and this system's users cannot be
 * pre-screened, so "behind" has to survive the colour being gone entirely.
 */
const SEVERITY_TEXT: Record<Variance["severity"], string> = {
	critical: "font-semibold text-status-overdue-foreground",
	behind: "font-medium text-status-returned-foreground",
	"on-plan": "text-muted-foreground",
	ahead: "text-status-completed-foreground",
};

/** aria-hidden — the direction is already stated in the text beside it. */
const SEVERITY_GLYPH: Record<Variance["severity"], string> = {
	critical: "▼",
	behind: "▼",
	"on-plan": "=",
	ahead: "▲",
};

export function VarianceFigure({
	variance,
	className,
	fallback = "No baseline",
}: {
	variance: Variance | null;
	className?: string;
	fallback?: string;
}) {
	if (!variance) {
		return (
			<span className={cn("text-muted-foreground", className)}>{fallback}</span>
		);
	}
	return (
		<span
			className={cn(
				"inline-flex items-baseline gap-1.5 whitespace-nowrap",
				SEVERITY_TEXT[variance.severity],
				className,
			)}
		>
			<span aria-hidden="true" className="shrink-0 text-[0.7em]">
				{SEVERITY_GLYPH[variance.severity]}
			</span>
			{variance.text}
		</span>
	);
}

/**
 * The answer-first line at the top of the drill-down: legible from across the
 * room, thirty seconds before a board meeting. This is the largest piece of
 * type on the screen and it is a sentence, not a number — "8.00% behind plan"
 * is the thing the board asks about, and it needs no decoding.
 */
export function VarianceHeadline({
	variance,
	className,
}: {
	variance: Variance | null;
	className?: string;
}) {
	if (!variance) {
		return (
			<p className={cn("text-xl text-muted-foreground text-balance", className)}>
				No approved figure to compare against the baseline yet.
			</p>
		);
	}
	return (
		<p
			className={cn(
				"flex items-baseline gap-2 text-3xl leading-tight font-semibold tracking-tight text-balance",
				SEVERITY_TEXT[variance.severity],
				className,
			)}
		>
			<span aria-hidden="true" className="shrink-0 text-2xl">
				{SEVERITY_GLYPH[variance.severity]}
			</span>
			{variance.text}
		</p>
	);
}
