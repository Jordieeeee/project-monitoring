/**
 * Calendar grid arithmetic for the date picker.
 *
 * 🔴 EVERYTHING HERE IS A "YYYY-MM-DD" STRING, NEVER A `Date`.
 *
 * The rest of this product stores dates as UTC midnight (`toUtcDate` in
 * `lib/periods.ts`), and the moment a calendar starts doing arithmetic on
 * `Date` objects in a browser at UTC+8 it drifts by a day. The specific trap:
 * `new Date().toISOString().slice(0, 10)` — which is how `toDateInputValue`
 * works and is correct for the UTC-midnight dates it is given — returns
 * *yesterday* for a user in Manila at any local time before 08:00. For a
 * picker whose whole job is to know what "today" is, that is not acceptable.
 *
 * So: today is read from the LOCAL wall clock, every value is a plain string,
 * comparison is lexicographic (which is exactly chronological for this format),
 * and no timezone conversion happens anywhere in this file.
 *
 * Client-safe: no database, no secrets, no authorization.
 */

export type IsoDate = string;

export const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

const MONTH_SHORT = [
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
] as const;

/**
 * Weeks start on Sunday, which is the convention on Philippine wall calendars
 * and in the LGU forms this system's users already fill in.
 */
export const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const WEEKDAY_FULL = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
] as const;

function pad(value: number): string {
	return `${value}`.padStart(2, "0");
}

export function isoFrom(year: number, month: number, day: number): IsoDate {
	return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export function parseIso(
	iso: string,
): { year: number; month: number; day: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]) - 1;
	const day = Number(match[3]);
	if (month < 0 || month > 11) return null;
	if (day < 1 || day > daysInMonth(year, month)) return null;
	return { year, month, day };
}

export function isValidIso(iso: string): boolean {
	return parseIso(iso) !== null;
}

/** Today on the USER'S wall clock. Never derived from a UTC conversion. */
export function todayIso(): IsoDate {
	const now = new Date();
	return isoFrom(now.getFullYear(), now.getMonth(), now.getDate());
}

export function daysInMonth(year: number, month: number): number {
	// Day 0 of the next month is the last day of this one.
	return new Date(year, month + 1, 0).getDate();
}

/** Lexicographic comparison is chronological for this format. */
export function compareIso(a: IsoDate, b: IsoDate): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export function addMonths(
	{ year, month }: { year: number; month: number },
	delta: number,
): { year: number; month: number } {
	const total = year * 12 + month + delta;
	return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

/** Move by whole days, clamping into the target month when it is shorter. */
export function addDays(iso: IsoDate, delta: number): IsoDate {
	const parsed = parseIso(iso);
	if (!parsed) return iso;
	// Local-noon construction: adding days through a DST boundary at local
	// midnight can land on the same calendar day twice.
	const date = new Date(parsed.year, parsed.month, parsed.day + delta, 12);
	return isoFrom(date.getFullYear(), date.getMonth(), date.getDate());
}

export type CalendarCell = {
	iso: IsoDate;
	day: number;
	/** False for the leading/trailing days borrowed from adjacent months. */
	inMonth: boolean;
};

/**
 * Six weeks of cells covering the given month.
 *
 * Always 42 cells, never fewer: a grid that changes height between months
 * makes the popup jump under the pointer as the user pages through it.
 */
export function monthGrid(year: number, month: number): CalendarCell[] {
	const firstWeekday = new Date(year, month, 1).getDay();
	const cells: CalendarCell[] = [];

	for (let index = 0; index < 42; index += 1) {
		const offset = index - firstWeekday;
		const date = new Date(year, month, 1 + offset, 12);
		cells.push({
			iso: isoFrom(date.getFullYear(), date.getMonth(), date.getDate()),
			day: date.getDate(),
			inMonth: date.getMonth() === month,
		});
	}

	return cells;
}

/** "30 Nov 2026" — the same shape as `formatDate` in `lib/periods.ts`. */
export function formatIso(iso: IsoDate): string {
	const parsed = parseIso(iso);
	if (!parsed) return "";
	return `${parsed.day} ${MONTH_SHORT[parsed.month]} ${parsed.year}`;
}

/** "Monday, 30 November 2026" — the accessible name of a day cell. */
export function formatIsoLong(iso: IsoDate): string {
	const parsed = parseIso(iso);
	if (!parsed) return "";
	const weekday = new Date(parsed.year, parsed.month, parsed.day, 12).getDay();
	return `${WEEKDAY_FULL[weekday]}, ${parsed.day} ${MONTH_NAMES[parsed.month]} ${parsed.year}`;
}

/** A range being picked on a calendar: `to` is null after the first click. */
export type IsoRange = { from: IsoDate; to: IsoDate | null };

/**
 * One click on a range calendar. The first click starts a range, the second
 * closes it — in whichever order the two days were chosen — and a click on a
 * finished range starts a new one.
 */
export function extendRange(range: IsoRange | null, iso: IsoDate): IsoRange {
	if (!range || range.to !== null) return { from: iso, to: null };
	return compareIso(iso, range.from) < 0
		? { from: iso, to: range.from }
		: { from: range.from, to: iso };
}

/** "19 Nov 2026", "1 – 19 Nov 2026", "28 Oct – 19 Nov 2026" or "28 Dec 2025 – 3 Jan 2026". */
export function formatIsoRange(from: IsoDate, to: IsoDate): string {
	const a = parseIso(from);
	const b = parseIso(to);
	if (!a || !b) return "";
	if (from === to) return formatIso(from);
	if (a.year !== b.year) return `${formatIso(from)} – ${formatIso(to)}`;
	if (a.month !== b.month) return `${a.day} ${MONTH_SHORT[a.month]} – ${formatIso(to)}`;
	return `${a.day} – ${formatIso(to)}`;
}
