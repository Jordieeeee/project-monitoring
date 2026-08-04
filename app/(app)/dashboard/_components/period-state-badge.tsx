import type { ReactNode } from "react";

import { StatusPill, type PillTone } from "@/components/status-pill";
import {
	PERIOD_STATE_LABELS,
	PERIOD_STATE_MEANING,
	type PeriodState,
} from "@/lib/monitoring";

/**
 * Period state, on the shared pill.
 *
 * The dashboard adds exactly one colour to the system — `--status-overdue` —
 * because silence is a different problem from being behind, and reusing amber
 * for both would erase the distinction. Everything else maps onto tones the
 * project and report badges already use.
 *
 * `NOT_DUE` is the one state with no fill at all: a period that has not
 * arrived yet is not news, and giving it a colour would put five pills of
 * equal weight in a column where only two of them mean anything.
 */
const STATE_TONES: Record<PeriodState, PillTone> = {
	APPROVED: "completed",
	PENDING_REVIEW: "ongoing",
	RETURNED: "returned",
	OVERDUE: "overdue",
	DRAFT: "neutral",
	NOT_DUE: "quiet",
};

export function PeriodStateBadge({
	state,
	className,
}: {
	state: PeriodState;
	className?: string;
}) {
	return (
		<StatusPill
			tone={STATE_TONES[state]}
			title={PERIOD_STATE_MEANING[state]}
			className={cnNotDue(state, className)}
		>
			{PERIOD_STATE_LABELS[state]}
		</StatusPill>
	);
}

/** NOT_DUE loses even the muted fill — an outline is enough for "not yet". */
function cnNotDue(state: PeriodState, className?: string): string {
	const base = state === "NOT_DUE" ? "bg-transparent" : "";
	return [base, className].filter(Boolean).join(" ");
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
	children: ReactNode;
}) {
	const pillTone: PillTone =
		tone === "pending" ? "ongoing" : tone === "neutral" ? "quiet" : tone;
	return <StatusPill tone={pillTone}>{children}</StatusPill>;
}
