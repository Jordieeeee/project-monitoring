/**
 * Reporting periods.
 *
 * The client has NOT confirmed whether reporting is monthly, quarterly or
 * per-milestone (see CLAUDE.md §8). This module is the single place that
 * assumes MONTHLY. `ProgressReport.period` / `ProjectTarget.period` stay
 * opaque strings in the database, so switching granularity means editing this
 * file only — no migration, no change to the baseline editor.
 */

export const PERIOD_GRANULARITY = "monthly" as const;

/** Human label for the granularity, used in UI copy. */
export const PERIOD_NOUN = "month";
export const PERIOD_NOUN_PLURAL = "months";

/** A period key, e.g. "2026-08". Lexicographic order === chronological order. */
export type Period = string;

export const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Hard ceiling so a mistyped date cannot generate an unbounded row set. */
export const MAX_PERIODS_PER_PROJECT = 240;

export function isPeriod(value: string): boolean {
	return PERIOD_PATTERN.test(value);
}

/** Compare two period keys chronologically. */
export function comparePeriods(a: Period, b: Period): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Period containing a given date. Uses UTC parts because dates are stored as
 * UTC midnight (see `toUtcDate`), so local time zone never shifts the month.
 */
export function periodOf(date: Date): Period {
	const year = date.getUTCFullYear();
	const month = `${date.getUTCMonth() + 1}`.padStart(2, "0");
	return `${year}-${month}`;
}

/** Parse "YYYY-MM-DD" (the value of an <input type="date">) as UTC midnight. */
export function toUtcDate(isoDate: string): Date | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
	if (!match) return null;
	const [, y, m, d] = match;
	const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
	if (
		date.getUTCFullYear() !== Number(y) ||
		date.getUTCMonth() !== Number(m) - 1 ||
		date.getUTCDate() !== Number(d)
	) {
		return null; // e.g. 2026-02-31
	}
	return date;
}

/** "YYYY-MM-DD" for an <input type="date"> default value. */
export function toDateInputValue(date: Date | null): string {
	return date?.toISOString().slice(0, 10) ?? "";
}

export function nextPeriod(period: Period): Period {
	const year = Number(period.slice(0, 4));
	const month = Number(period.slice(5, 7));
	return month === 12
		? `${year + 1}-01`
		: `${year}-${`${month + 1}`.padStart(2, "0")}`;
}

/**
 * Every reporting period covered by a project, inclusive of the periods
 * containing `start` and `end`. Accepts "YYYY-MM-DD" strings (client) or Dates
 * (server). Returns [] when either date is unparseable or end precedes start.
 */
export function generatePeriods(
	start: string | Date,
	end: string | Date,
): Period[] {
	const startDate = typeof start === "string" ? toUtcDate(start) : start;
	const endDate = typeof end === "string" ? toUtcDate(end) : end;
	if (!startDate || !endDate) return [];

	const first = periodOf(startDate);
	const last = periodOf(endDate);
	if (comparePeriods(first, last) > 0) return [];

	const periods: Period[] = [];
	let current = first;
	while (comparePeriods(current, last) <= 0) {
		periods.push(current);
		if (periods.length >= MAX_PERIODS_PER_PROJECT) break;
		current = nextPeriod(current);
	}
	return periods;
}

const MONTH_LABELS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** "2026-08" → "Aug 2026". Falls back to the raw key if it is not monthly. */
export function formatPeriod(period: Period): string {
	if (!isPeriod(period)) return period;
	const label = MONTH_LABELS[Number(period.slice(5, 7)) - 1];
	return `${label} ${period.slice(0, 4)}`;
}

/** Unambiguous project date rendering: "02 Aug 2026". */
export function formatDate(date: Date | null): string {
	if (!date) return "Not set";
	const day = `${date.getUTCDate()}`.padStart(2, "0");
	return `${day} ${MONTH_LABELS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

const MANILA_PARTS = new Intl.DateTimeFormat("en-US", {
	day: "2-digit",
	month: "short",
	year: "numeric",
	hour: "numeric",
	minute: "2-digit",
	hour12: true,
	timeZone: "Asia/Manila",
});

/**
 * Audit timestamps: "22 Jun 2026, 10:11 PM", in the District's timezone
 * whatever the host's. Day-first like `formatDate`, so a date reads the same
 * way on every screen — the product used to show "03 May 2026", "Jun 22, 2026"
 * and "2026-05-23" for the same kind of fact.
 */
export function formatDateTime(date: Date): string {
	const part = Object.fromEntries(MANILA_PARTS.formatToParts(date).map((p) => [p.type, p.value]));
	return `${part.day} ${part.month} ${part.year}, ${part.hour}:${part.minute} ${part.dayPeriod}`;
}

/** A calendar date (stored as UTC midnight) relative to today in Manila: "in 3 days", "2 days ago", "today". */
export function daysFromToday(date: Date, now: Date = new Date()): number {
	const today = Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now));
	const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
	return Math.round((target - today) / 86_400_000);
}

export function describeDue(date: Date, now: Date = new Date()): string {
	const days = daysFromToday(date, now);
	if (days === 0) return "Due today";
	if (days === 1) return "Due tomorrow";
	if (days > 1) return `Due in ${days} days`;
	if (days === -1) return "1 day overdue";
	return `${-days} days overdue`;
}
