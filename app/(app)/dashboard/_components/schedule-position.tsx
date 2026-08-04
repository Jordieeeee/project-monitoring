import type { SchedulePosition } from "@/lib/monitoring";
import { formatDate } from "@/lib/periods";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { cn } from "@/lib/utils";

/**
 * Where the project stands against its schedule — against both schedules when
 * the dates were revised.
 *
 * This is elapsed TIME, not planned accomplishment, and says so. The planned
 * baseline locks the moment a report exists (CLAUDE.md §4), so a date revision
 * produces no second baseline to draw; what it does change is how much of the
 * schedule has been consumed. That is the comparison the board actually asks
 * for — "behind the original, on track against the revised" — and stating it as
 * time keeps it from being mistaken for a re-planned target.
 */
const STATE_TEXT = {
	ahead: "text-status-completed-foreground",
	"on-plan": "text-muted-foreground",
	behind: "text-status-returned-foreground",
} as const;

export function SchedulePositionList({
	schedules,
	className,
}: {
	schedules: SchedulePosition[];
	className?: string;
}) {
	return (
		<div className={cn("space-y-4", className)}>
			{schedules.map((schedule) => (
				<div key={schedule.which} className="space-y-1.5">
					<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
						<span className="text-sm font-medium">
							{schedule.which === "revised"
								? "Revised schedule"
								: "Original schedule"}
						</span>
						<span className="num text-xs text-muted-foreground">
							{formatDate(schedule.startDate)} →{" "}
							{formatDate(schedule.targetCompletionDate)}
						</span>
					</div>
					<p className="text-sm">
						<span className="num font-medium">
							{schedule.elapsedText}
							{PRIMARY_METRIC.unit}
						</span>{" "}
						<span className="text-muted-foreground">of the time elapsed</span>
						{schedule.text && (
							<>
								{" · "}
								<span
									className={cn(
										schedule.state ? STATE_TEXT[schedule.state] : undefined,
										schedule.state === "behind" && "font-medium",
									)}
								>
									{schedule.text}
								</span>
							</>
						)}
					</p>
					{schedule.isOverrun && (
						<p className="text-xs font-medium text-status-overdue-foreground">
							The target completion date has passed.
						</p>
					)}
				</div>
			))}
			<p className="text-xs leading-normal text-muted-foreground text-pretty">
				Time elapsed, not a planned target. The planned baseline is fixed to the
				schedule it was drawn against and is never re-cut when dates move.
			</p>
		</div>
	);
}
