"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	addDays,
	addMonths,
	compareIso,
	formatIso,
	formatIsoLong,
	isValidIso,
	monthGrid,
	MONTH_NAMES,
	parseIso,
	todayIso,
	WEEKDAY_LABELS,
	type IsoDate,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

/**
 * A date field with a real calendar behind it.
 *
 * WHY NOT `<input type="date">`, which this replaced: its picker is drawn by
 * the operating system, so it cannot show the one thing this form needs it to —
 * that a date is unselectable and why. Chrome renders `min` as a greyed cell,
 * Firefox ignores it visually, and Safari on iOS shows a wheel with no notion
 * of a floor at all. The rule "you cannot schedule into the past" has to be
 * visible in the control, not discovered on submit.
 *
 * NO NEW DEPENDENCY. The grid arithmetic is `lib/calendar.ts` and the popup is
 * Base UI's Popover, which is already installed — the same call this project
 * made for the S-curve, where a charting library was rejected in favour of
 * hand-built SVG.
 *
 * 🔴 THE VALUE POSTED IS UNCHANGED. A hidden input carries the same
 * "YYYY-MM-DD" string the native input used to submit, so
 * `lib/server/projects/schema.ts` and every server rule are untouched.
 *
 * 🔴 `min` IS A UI AFFORDANCE, NOT A DATA RULE. It is deliberately not
 * enforced on the server, because the registry already holds projects whose
 * start dates are years in the past and an admin must still be able to open
 * and re-save them. `minIso` below is therefore relaxed to whatever the field
 * already holds — see `effectiveMin`.
 */

type DateFieldProps = {
	id: string;
	name: string;
	value: IsoDate | "";
	onChange: (value: IsoDate | "") => void;
	/** Earliest selectable date. Dates before it are rendered unselectable. */
	minIso?: IsoDate;
	/** Why the floor exists, shown in the popup so the rule is never silent. */
	minReason?: string;
	invalid?: boolean;
	"aria-describedby"?: string;
};

export function DateField({
	id,
	name,
	value,
	onChange,
	minIso,
	minReason,
	invalid,
	"aria-describedby": describedBy,
}: DateFieldProps) {
	const [open, setOpen] = useState(false);
	const [today, setToday] = useState<IsoDate | null>(null);
	const gridId = useId();
	const gridRef = useRef<HTMLDivElement>(null);
	/** Set when a keystroke moved the focused day, so focus follows it. */
	const shouldFocusRef = useRef(false);

	/*
	  "Today" is read on the client, after mount. Rendering it on the server
	  would bake the SERVER's date into the HTML: this app is deployed on
	  Vercel, whose runtime clock is UTC, so a user in Manila opening the form
	  before 08:00 would be shown yesterday as today and — worse — allowed to
	  pick a day the floor should have blocked. `null` until mounted, so the
	  first paint simply has no "today" marker rather than a wrong one.

	  The interval catches the form being left open across midnight.
	*/
	useEffect(() => {
		const sync = () => setToday(todayIso());
		sync();
		const timer = setInterval(sync, 60_000);
		return () => clearInterval(timer);
	}, []);

	/**
	 * An already-saved date is always reachable, even when it is before the
	 * floor. Without this, opening an existing project whose start date was in
	 * 2024 would show its own value as unselectable and the admin could not
	 * re-save the record without changing it.
	 */
	const effectiveMin = useMemo(() => {
		if (!minIso) return undefined;
		if (value && isValidIso(value) && compareIso(value, minIso) < 0) {
			return value;
		}
		return minIso;
	}, [minIso, value]);

	const selected = value && isValidIso(value) ? value : null;

	/** The month on screen. Follows the selection, else today, else this month. */
	const [view, setView] = useState(() => {
		const base = parseIso(value || "") ?? parseIso(todayIso());
		return base
			? { year: base.year, month: base.month }
			: { year: 1970, month: 0 };
	});

	/** The cell that owns the tab stop — roving tabindex across the grid. */
	const [focusedIso, setFocusedIso] = useState<IsoDate>(
		() => value || todayIso(),
	);

	// Opening the popup should land on something meaningful: the chosen date,
	// otherwise today, otherwise the earliest date that can be chosen at all.
	useEffect(() => {
		if (!open) return;
		const target = selected ?? (today && isSelectable(today) ? today : effectiveMin) ?? today ?? todayIso();
		const parsed = parseIso(target);
		if (parsed) setView({ year: parsed.year, month: parsed.month });
		setFocusedIso(target);
		shouldFocusRef.current = true;
		// `isSelectable` is stable for the values used here.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	function isSelectable(iso: IsoDate): boolean {
		if (!effectiveMin) return true;
		return compareIso(iso, effectiveMin) >= 0;
	}

	const cells = useMemo(
		() => monthGrid(view.year, view.month),
		[view.year, view.month],
	);

	// Move focus to the day the keyboard just landed on, after it renders.
	useEffect(() => {
		if (!shouldFocusRef.current) return;
		shouldFocusRef.current = false;
		const node = gridRef.current?.querySelector<HTMLButtonElement>(
			`[data-iso="${focusedIso}"]`,
		);
		node?.focus();
	}, [focusedIso, view]);

	function moveFocus(next: IsoDate) {
		const parsed = parseIso(next);
		if (!parsed) return;
		if (parsed.year !== view.year || parsed.month !== view.month) {
			setView({ year: parsed.year, month: parsed.month });
		}
		setFocusedIso(next);
		shouldFocusRef.current = true;
	}

	function onGridKeyDown(event: React.KeyboardEvent) {
		const moves: Record<string, number> = {
			ArrowLeft: -1,
			ArrowRight: 1,
			ArrowUp: -7,
			ArrowDown: 7,
		};

		if (event.key in moves) {
			event.preventDefault();
			moveFocus(addDays(focusedIso, moves[event.key]));
			return;
		}
		if (event.key === "Home" || event.key === "End") {
			event.preventDefault();
			const parsed = parseIso(focusedIso);
			if (!parsed) return;
			const weekday = new Date(
				parsed.year,
				parsed.month,
				parsed.day,
				12,
			).getDay();
			moveFocus(
				addDays(focusedIso, event.key === "Home" ? -weekday : 6 - weekday),
			);
			return;
		}
		if (event.key === "PageUp" || event.key === "PageDown") {
			event.preventDefault();
			const delta = event.key === "PageUp" ? -1 : 1;
			const next = addMonths(view, delta);
			setView(next);
			const parsed = parseIso(focusedIso);
			const day = Math.min(
				parsed?.day ?? 1,
				new Date(next.year, next.month + 1, 0).getDate(),
			);
			setFocusedIso(
				`${next.year}-${`${next.month + 1}`.padStart(2, "0")}-${`${day}`.padStart(2, "0")}`,
			);
			shouldFocusRef.current = true;
		}
	}

	function choose(iso: IsoDate) {
		if (!isSelectable(iso)) return;
		onChange(iso);
		setOpen(false);
	}

	const yearOptions = useMemo(() => {
		const anchor = parseIso(today ?? todayIso())?.year ?? view.year;
		const first = Math.min(anchor - 5, view.year);
		return Array.from({ length: 26 }, (_, index) => first + index);
	}, [today, view.year]);

	const canGoBack = !effectiveMin || firstOfMonth(view) > effectiveMin;

	return (
		<>
			{/*
			  The posted value. Same name, same format, same server contract as
			  the <input type="date"> this replaced.
			*/}
			<input type="hidden" name={name} value={value} readOnly />

			<Popover.Root open={open} onOpenChange={setOpen}>
				<Popover.Trigger
					render={
						<button
							type="button"
							id={id}
							aria-invalid={invalid || undefined}
							aria-describedby={describedBy}
							className={cn(
								"flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-left text-base transition-[color,background-color,border-color,box-shadow] duration-(--duration-fast) ease-out sm:h-9 sm:text-sm",
								"hover:border-ring/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
								"aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
							)}
						/>
					}
				>
					<span className={cn("num", !selected && "text-muted-foreground")}>
						{selected ? formatIso(selected) : "Choose a date"}
					</span>
					<CalendarDays
						aria-hidden="true"
						className="size-4 shrink-0 text-muted-foreground"
					/>
				</Popover.Trigger>

				<Popover.Portal>
					<Popover.Positioner sideOffset={6} align="start" className="z-50">
						{/*
						  Origin-aware scale-in from the trigger — the popover rule in
						  CLAUDE.md §10. 180ms in, 120ms out, transform and opacity only.
						*/}
						<Popover.Popup
							className={cn(
								"w-[min(20.5rem,var(--available-width))] origin-(--transform-origin) rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg",
								"transition-[transform,opacity] duration-(--duration-enter) ease-out",
								"data-starting-style:scale-[0.97] data-starting-style:opacity-0",
								"data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit)",
							)}
						>
							{/* ── Month / year navigation ─────────────────────────── */}
							<div className="flex items-center gap-1.5">
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									disabled={!canGoBack}
									aria-label={`Previous month, ${MONTH_NAMES[addMonths(view, -1).month]} ${addMonths(view, -1).year}`}
									onClick={() => setView(addMonths(view, -1))}
								>
									<ChevronLeft aria-hidden="true" />
								</Button>

								<div className="flex flex-1 items-center gap-1.5">
									<select
										aria-label="Month"
										value={view.month}
										onChange={(event) =>
											setView({ ...view, month: Number(event.target.value) })
										}
										className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									>
										{MONTH_NAMES.map((month, index) => (
											<option key={month} value={index}>
												{month}
											</option>
										))}
									</select>
									<select
										aria-label="Year"
										value={view.year}
										onChange={(event) =>
											setView({ ...view, year: Number(event.target.value) })
										}
										className="num h-8 rounded-md border border-input bg-card px-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									>
										{yearOptions.map((year) => (
											<option key={year} value={year}>
												{year}
											</option>
										))}
									</select>
								</div>

								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									aria-label={`Next month, ${MONTH_NAMES[addMonths(view, 1).month]} ${addMonths(view, 1).year}`}
									onClick={() => setView(addMonths(view, 1))}
								>
									<ChevronRight aria-hidden="true" />
								</Button>
							</div>

							{/* ── Weekday header ──────────────────────────────────── */}
							<div className="mt-3 grid grid-cols-7 gap-0.5">
								{WEEKDAY_LABELS.map((label) => (
									<div
										key={label}
										aria-hidden="true"
										className="eyebrow flex h-7 items-center justify-center"
									>
										{label}
									</div>
								))}
							</div>

							{/* ── Day grid ────────────────────────────────────────── */}
							<div
								ref={gridRef}
								role="grid"
								aria-labelledby={gridId}
								onKeyDown={onGridKeyDown}
								className="grid grid-cols-7 gap-0.5"
							>
								<span id={gridId} className="sr-only" aria-live="polite">
									{MONTH_NAMES[view.month]} {view.year}
								</span>
								{cells.map((cell) => {
									const selectable = isSelectable(cell.iso);
									const isSelected = selected === cell.iso;
									const isToday = today === cell.iso;
									return (
										<button
											key={cell.iso}
											type="button"
											role="gridcell"
											data-iso={cell.iso}
											tabIndex={cell.iso === focusedIso ? 0 : -1}
											disabled={!selectable}
											aria-selected={isSelected}
											aria-current={isToday ? "date" : undefined}
											aria-label={`${formatIsoLong(cell.iso)}${isToday ? ", today" : ""}${selectable ? "" : ", unavailable"}`}
											onClick={() => choose(cell.iso)}
											onFocus={() => setFocusedIso(cell.iso)}
											className={cn(
												"num relative flex h-9 items-center justify-center rounded-md text-sm tabular-nums",
												"transition-colors duration-(--duration-fast) ease-out",
												"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
												// Adjacent-month days stay visible but recede: hiding
												// them makes the first and last weeks look broken.
												!cell.inMonth && "text-muted-foreground/45",
												selectable &&
													!isSelected &&
													"hover:bg-accent hover:text-accent-foreground",
												// 🔴 Unavailable days are struck through as well as
												// dimmed. Dimming alone is a colour-only signal, and
												// this grid is the one place the past-date rule is
												// communicated.
												!selectable &&
													"cursor-not-allowed text-muted-foreground/40 line-through decoration-muted-foreground/50",
												isSelected &&
													"bg-primary font-semibold text-primary-foreground",
												isToday &&
													!isSelected &&
													"font-semibold text-primary ring-1 ring-primary/40 ring-inset",
											)}
										>
											{cell.day}
											{/* A dot under today, so "today" survives greyscale
											    and does not rely on the ring colour alone. */}
											{isToday && (
												<span
													aria-hidden="true"
													className={cn(
														"absolute bottom-1 size-1 rounded-full",
														isSelected ? "bg-primary-foreground" : "bg-primary",
													)}
												/>
											)}
										</button>
									);
								})}
							</div>

							{/* ── Footer ──────────────────────────────────────────── */}
							<div className="mt-3 flex items-center justify-between gap-3 border-t pt-3">
								<p className="text-xs leading-snug text-muted-foreground text-pretty">
									{minReason ??
										(today ? `Today is ${formatIso(today)}.` : " ")}
								</p>
								{today && isSelectable(today) && (
									<Button
										type="button"
										variant="outline"
										size="sm"
										className="shrink-0"
										onClick={() => choose(today)}
									>
										Today
									</Button>
								)}
							</div>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</>
	);
}

function firstOfMonth({ year, month }: { year: number; month: number }): string {
	return `${year}-${`${month + 1}`.padStart(2, "0")}-01`;
}
