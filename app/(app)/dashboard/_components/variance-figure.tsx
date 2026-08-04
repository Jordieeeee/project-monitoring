import type { Variance } from "@/lib/monitoring";
import { cn } from "@/lib/utils";

/**
 * Variance as words and direction — "8.00% behind plan" — never a pair of
 * figures the reader has to subtract. The wording comes from the server; this
 * only decides how loudly to say it.
 */
const SEVERITY_TEXT: Record<Variance["severity"], string> = {
	critical: "font-medium text-status-overdue-foreground",
	behind: "font-medium text-status-returned-foreground",
	"on-plan": "text-muted-foreground",
	ahead: "text-status-completed-foreground",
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
				"whitespace-nowrap",
				SEVERITY_TEXT[variance.severity],
				className,
			)}
		>
			{variance.text}
		</span>
	);
}

/**
 * The answer-first line at the top of the drill-down: legible from across the
 * room, thirty seconds before a board meeting.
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
			<p className={cn("text-lg text-muted-foreground text-balance", className)}>
				No approved figure to compare against the baseline yet.
			</p>
		);
	}
	return (
		<p
			className={cn(
				"text-2xl font-semibold tracking-tight text-balance",
				SEVERITY_TEXT[variance.severity],
				className,
			)}
		>
			{variance.text}
		</p>
	);
}
