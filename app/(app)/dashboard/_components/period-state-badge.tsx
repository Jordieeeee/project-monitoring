import {
	PERIOD_STATE_LABELS,
	PERIOD_STATE_MEANING,
	type PeriodState,
} from "@/lib/monitoring";
import { cn } from "@/lib/utils";

/**
 * Period state, on the established status tokens.
 *
 * The dashboard adds exactly one colour to the system — `--status-overdue` —
 * because silence is a different problem from being behind and reusing amber
 * for both would erase the distinction. Everything else maps onto tokens the
 * project and report badges already use. The label always renders: colour is
 * reinforcement, never the only signal.
 */
const STATE_CLASSES: Record<PeriodState, string> = {
	APPROVED: "bg-status-completed text-status-completed-foreground",
	PENDING_REVIEW: "bg-status-ongoing text-status-ongoing-foreground",
	RETURNED: "bg-status-returned text-status-returned-foreground",
	OVERDUE: "bg-status-overdue text-status-overdue-foreground",
	DRAFT:
		"bg-status-archived text-status-archived-foreground ring-1 ring-inset ring-border",
	NOT_DUE: "bg-transparent text-muted-foreground ring-1 ring-inset ring-border",
};

export function PeriodStateBadge({
	state,
	className,
}: {
	state: PeriodState;
	className?: string;
}) {
	return (
		<span
			title={PERIOD_STATE_MEANING[state]}
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap",
				STATE_CLASSES[state],
				className,
			)}
		>
			{PERIOD_STATE_LABELS[state]}
		</span>
	);
}

/**
 * Workflow counts — overdue, awaiting review, returned — rendered as a pill
 * that is deliberately unlike every figure on the page. A reader must never
 * mistake "3 overdue" for a progress number, so these carry a noun, never a
 * bare integer, and never sit in a numeric column.
 */
export function WorkflowTag({
	tone,
	children,
}: {
	tone: "overdue" | "pending" | "returned" | "neutral";
	children: React.ReactNode;
}) {
	const classes = {
		overdue: "bg-status-overdue text-status-overdue-foreground",
		pending: "bg-status-ongoing text-status-ongoing-foreground",
		returned: "bg-status-returned text-status-returned-foreground",
		neutral:
			"bg-muted text-muted-foreground ring-1 ring-inset ring-border",
	}[tone];

	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap",
				classes,
			)}
		>
			{children}
		</span>
	);
}
