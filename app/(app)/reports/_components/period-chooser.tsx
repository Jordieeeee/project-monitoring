"use client";

import { useActionState } from "react";

import { FormAlert } from "@/components/form-alert";
import { formatPeriod } from "@/lib/periods";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { startReport } from "@/lib/server/reports/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";
import { cn } from "@/lib/utils";

/**
 * Choosing the period is what starts the report.
 *
 * A form, not a list of links. Picking a period persists the draft, and a
 * mutation must travel as a POST — Next prefetches `<Link>` targets on hover
 * and in the viewport, so a link here would create draft rows for periods the
 * submitter only looked at.
 *
 * Each period is its own submit button, so the whole control is reachable and
 * operable from the keyboard with no JavaScript beyond the action itself, and
 * the clicked button carries the period it stands for.
 */
export type PeriodOption = {
	period: string;
	planned: string;
	isFuture: boolean;
	/** An existing draft of this caller's, continued rather than started. */
	resumes: boolean;
};

export function PeriodChooser({
	projectId,
	options,
	/** Period deep-linked from the reports inbox, highlighted for one click. */
	suggested,
}: {
	projectId: string;
	options: PeriodOption[];
	suggested: string | null;
}) {
	const [state, formAction, pending] = useActionState(
		startReport,
		EMPTY_ACTION_STATE,
	);

	return (
		<form action={formAction} className="space-y-3">
			<input type="hidden" name="projectId" value={projectId} readOnly />

			{state.formError && <FormAlert>{state.formError}</FormAlert>}

			<ul className="flex flex-wrap gap-2">
				{options.map((option) => {
					const highlighted = option.period === suggested;
					return (
						<li key={option.period}>
							<button
								type="submit"
								name="period"
								value={option.period}
								disabled={pending}
								className={cn(
									"press inline-flex flex-col gap-0.5 rounded-lg border px-3.5 py-2.5 text-left text-sm",
									"transition-[color,background-color,border-color,transform] duration-(--duration-fast) ease-(--ease-out)",
									"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
									"disabled:cursor-not-allowed disabled:opacity-50",
									highlighted
										? "border-foreground/40 bg-muted font-medium"
										: "hover:border-foreground/20 hover:bg-muted/50",
								)}
							>
								<span className="num">{formatPeriod(option.period)}</span>
								<span className="text-xs font-normal text-muted-foreground">
									{option.resumes
										? "Continue draft"
										: option.isFuture
											? "Not yet started"
											: `Planned ${option.planned}${PRIMARY_METRIC.unit}`}
								</span>
							</button>
						</li>
					);
				})}
			</ul>

			<p aria-live="polite" className="text-xs text-muted-foreground text-pretty">
				{pending
					? "Opening the report…"
					: "Choosing a period opens the report and saves it as a private draft, so you can attach files straight away."}
			</p>
		</form>
	);
}
