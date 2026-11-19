"use client";

import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	addDays,
	addMonths,
	compareIso,
	extendRange,
	formatIsoLong,
	formatIsoRange,
	isoFrom,
	monthGrid,
	MONTH_NAMES,
	parseIso,
	todayIso,
	WEEKDAY_LABELS,
	type IsoDate,
	type IsoRange,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

/**
 * THE PROJECTS DATE FILTER (2026-11-19) — replaced the Sort dropdown.
 *
 * One calendar, two clicks: the first picks the start day, the second the end
 * day (either order), and the list then shows only projects last updated in
 * that range, both days included. The range is applied the moment it is
 * complete, so there is no "Apply" button to forget. `onChange(null)` clears it.
 *
 * Built on the same `lib/calendar.ts` grid and Base UI Popover as the date
 * field the project form used, so it adds no dependency. "Today" is read after
 * mount on the user's clock, for the reason `DateField` gives: the server's
 * clock is UTC and would be a day behind in Manila before 08:00.
 */
export function DateRangeFilter({
	from,
	to,
	onChange,
	label,
	className,
}: {
	from: IsoDate | null;
	to: IsoDate | null;
	onChange: (range: { from: IsoDate; to: IsoDate } | null) => void;
	label: string;
	className?: string;
}) {
	const applied = from && to ? { from, to } : null;
	const [open, setOpen] = useState(false);
	const [today, setToday] = useState<IsoDate | null>(null);
	const [draft, setDraft] = useState<IsoRange | null>(applied);
	const [hovered, setHovered] = useState<IsoDate | null>(null);
	const [view, setView] = useState(() => monthOf(from ?? todayIso()));
	const [focusedIso, setFocusedIso] = useState<IsoDate>(() => from ?? todayIso());
	const gridRef = useRef<HTMLDivElement>(null);
	const shouldFocusRef = useRef(false);
	const captionId = useId();

	useEffect(() => setToday(todayIso()), []);

	// Every opening starts from what is applied, on the month it ends in.
	useEffect(() => {
		if (!open) return;
		const anchor = to ?? todayIso();
		setDraft(applied);
		setHovered(null);
		setView(monthOf(anchor));
		setFocusedIso(anchor);
		shouldFocusRef.current = true;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	useEffect(() => {
		if (!shouldFocusRef.current) return;
		shouldFocusRef.current = false;
		gridRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${focusedIso}"]`)?.focus();
	}, [focusedIso, view]);

	const cells = useMemo(() => monthGrid(view.year, view.month), [view.year, view.month]);

	// While only the start is chosen, the hovered (or focused) day previews the end.
	const preview: { from: IsoDate; to: IsoDate } | null = draft
		? draft.to
			? { from: draft.from, to: draft.to }
			: (() => {
					const end = hovered ?? draft.from;
					return compareIso(end, draft.from) < 0 ? { from: end, to: draft.from } : { from: draft.from, to: end };
				})()
		: null;

	function apply(range: { from: IsoDate; to: IsoDate } | null) {
		onChange(range);
		setOpen(false);
	}

	function choose(iso: IsoDate) {
		const next = extendRange(draft, iso);
		setDraft(next);
		if (next.to) apply({ from: next.from, to: next.to });
	}

	function moveFocus(next: IsoDate) {
		const parsed = parseIso(next);
		if (!parsed) return;
		if (parsed.year !== view.year || parsed.month !== view.month) setView({ year: parsed.year, month: parsed.month });
		setFocusedIso(next);
		if (draft && !draft.to) setHovered(next);
		shouldFocusRef.current = true;
	}

	function onGridKeyDown(event: React.KeyboardEvent) {
		const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
		if (event.key in moves) {
			event.preventDefault();
			moveFocus(addDays(focusedIso, moves[event.key]));
		} else if (event.key === "PageUp" || event.key === "PageDown") {
			event.preventDefault();
			const next = addMonths(view, event.key === "PageUp" ? -1 : 1);
			const day = Math.min(parseIso(focusedIso)?.day ?? 1, new Date(next.year, next.month + 1, 0).getDate());
			moveFocus(isoFrom(next.year, next.month, day));
		}
	}

	const now = today ?? todayIso();
	const thisMonth = monthOf(now);
	const presets: { label: string; range: { from: IsoDate; to: IsoDate } }[] = [
		{ label: "Last 7 days", range: { from: addDays(now, -6), to: now } },
		{ label: "Last 30 days", range: { from: addDays(now, -29), to: now } },
		{ label: "This month", range: { from: isoFrom(thisMonth.year, thisMonth.month, 1), to: now } },
	];

	const previous = addMonths(view, -1);
	const next = addMonths(view, 1);

	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Trigger
				render={
					<button
						type="button"
						aria-label={applied ? `${label}: ${formatIsoRange(applied.from, applied.to)}. Change dates` : `${label}: any date. Choose dates`}
						className={cn(
							"flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-base text-foreground transition-[color,background-color,border-color,box-shadow] duration-(--duration-fast) ease-out md:h-9 md:text-sm",
							"hover:border-ring/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
							"data-popup-open:border-ring",
							className,
						)}
					/>
				}
			>
				<span className={cn("truncate", applied ? "num font-medium" : "text-muted-foreground")}>
					{applied ? formatIsoRange(applied.from, applied.to) : "Any date"}
				</span>
				<CalendarDays aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			</Popover.Trigger>

			<Popover.Portal>
				<Popover.Positioner sideOffset={6} align="end" collisionPadding={8} className="z-50">
					<Popover.Popup
						className={cn(
							"max-h-(--available-height) w-[min(20.5rem,var(--available-width))] origin-(--transform-origin) overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg",
							"transition-[transform,opacity] duration-(--duration-enter) ease-out",
							"data-starting-style:scale-[0.97] data-starting-style:opacity-0",
							"data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit)",
						)}
					>
						<div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick ranges">
							{presets.map((preset) => {
								const active = applied?.from === preset.range.from && applied?.to === preset.range.to;
								return (
									<Button
										key={preset.label}
										type="button"
										size="sm"
										variant={active ? "secondary" : "outline"}
										aria-pressed={active}
										onClick={() => apply(preset.range)}
									>
										{preset.label}
									</Button>
								);
							})}
						</div>

						<div className="mt-3 flex items-center gap-1.5 border-t pt-3">
							<Button type="button" variant="ghost" size="icon-sm" aria-label={`Previous month, ${MONTH_NAMES[previous.month]} ${previous.year}`} onClick={() => setView(previous)}>
								<ChevronLeft aria-hidden="true" />
							</Button>
							<p id={captionId} aria-live="polite" className="flex-1 text-center text-sm font-semibold">
								{MONTH_NAMES[view.month]} <span className="num">{view.year}</span>
							</p>
							<Button type="button" variant="ghost" size="icon-sm" aria-label={`Next month, ${MONTH_NAMES[next.month]} ${next.year}`} onClick={() => setView(next)}>
								<ChevronRight aria-hidden="true" />
							</Button>
						</div>

						<div className="mt-2 grid grid-cols-7">
							{WEEKDAY_LABELS.map((day) => (
								<div key={day} aria-hidden="true" className="eyebrow flex h-7 items-center justify-center">{day}</div>
							))}
						</div>

						<div
							ref={gridRef}
							role="grid"
							aria-labelledby={captionId}
							onKeyDown={onGridKeyDown}
							onMouseLeave={() => setHovered(null)}
							className="grid grid-cols-7 gap-y-0.5"
						>
							{cells.map((cell) => {
								const isStart = preview?.from === cell.iso;
								const isEnd = preview?.to === cell.iso;
								const inside = preview ? compareIso(cell.iso, preview.from) > 0 && compareIso(cell.iso, preview.to) < 0 : false;
								const isEdge = isStart || isEnd;
								const isToday = today === cell.iso;
								const spans = preview && preview.from !== preview.to;
								return (
									<div
										key={cell.iso}
										className={cn(
											"relative",
											// The band joining the two ends. Drawn behind the day, so the
											// end caps keep their own solid fill.
											inside && "bg-accent",
											spans && isStart && "bg-linear-to-r from-transparent from-50% to-accent to-50%",
											spans && isEnd && "bg-linear-to-l from-transparent from-50% to-accent to-50%",
										)}
									>
										<button
											type="button"
											role="gridcell"
											data-iso={cell.iso}
											tabIndex={cell.iso === focusedIso ? 0 : -1}
											aria-selected={isEdge || inside}
											aria-current={isToday ? "date" : undefined}
											aria-label={`${formatIsoLong(cell.iso)}${isToday ? ", today" : ""}${isStart ? ", start" : ""}${isEnd ? ", end" : ""}`}
											onClick={() => choose(cell.iso)}
											onMouseEnter={() => draft && !draft.to && setHovered(cell.iso)}
											onFocus={() => setFocusedIso(cell.iso)}
											className={cn(
												"num relative flex h-9 w-full items-center justify-center rounded-md text-sm tabular-nums",
												"transition-colors duration-(--duration-fast) ease-out",
												"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
												!cell.inMonth && !isEdge && !inside && "text-muted-foreground/45",
												!isEdge && "hover:bg-accent hover:text-accent-foreground",
												inside && "rounded-none text-accent-foreground",
												isEdge && "bg-primary font-semibold text-primary-foreground",
												isToday && !isEdge && "font-semibold text-primary ring-1 ring-primary/40 ring-inset",
											)}
										>
											{cell.day}
											{isToday && (
												<span aria-hidden="true" className={cn("absolute bottom-1 size-1 rounded-full", isEdge ? "bg-primary-foreground" : "bg-primary")} />
											)}
										</button>
									</div>
								);
							})}
						</div>

						<div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
							<p className="text-xs leading-snug text-muted-foreground text-pretty" aria-live="polite">
								{draft && !draft.to ? "Now choose the last day." : "Choose the first day, then the last."}
							</p>
							{applied && (
								<Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => apply(null)}>
									Clear
								</Button>
							)}
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function monthOf(iso: IsoDate): { year: number; month: number } {
	const parsed = parseIso(iso) ?? parseIso(todayIso())!;
	return { year: parsed.year, month: parsed.month };
}
