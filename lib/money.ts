/**
 * Philippine peso amounts.
 *
 * Money is a decimal string end to end: form input -> validation -> Prisma
 * `Decimal(15,2)` -> display. Nothing here converts to `number`, so no float
 * rounding can touch a budget figure.
 */

/** budget is Decimal(15,2): 13 integer digits, 2 fractional. */
const MAX_INTEGER_DIGITS = 13;
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export type ParsedAmount =
	| { ok: true; value: string }
	| { ok: false; error: string };

/**
 * Accepts what an admin actually types ("₱1,250,000", "1250000.5") and
 * normalises it to a canonical "1250000.50" string. Rejects everything else.
 */
export function parsePesoInput(raw: string): ParsedAmount {
	const cleaned = raw.replace(/[₱\s,_]/g, "").replace(/^\+/, "");
	if (cleaned === "") return { ok: false, error: "Budget is required." };
	if (!AMOUNT_PATTERN.test(cleaned)) {
		return {
			ok: false,
			error: "Enter a peso amount, e.g. 1,250,000.00 (no negative values).",
		};
	}

	const [whole, fraction = ""] = cleaned.split(".");
	const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
	if (trimmedWhole.length > MAX_INTEGER_DIGITS) {
		return { ok: false, error: "Budget is larger than this system supports." };
	}
	if (trimmedWhole === "0" && Number(fraction || 0) === 0) {
		return { ok: false, error: "Budget must be greater than zero." };
	}

	return { ok: true, value: `${trimmedWhole}.${fraction.padEnd(2, "0")}` };
}

function groupDigits(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * "1250000.50" -> "₱1,250,000.50". Accepts anything with a decimal `toString`
 * (Prisma `Decimal`) so server components can format without conversion.
 */
export function formatPeso(value: { toString(): string } | string): string {
	const raw = typeof value === "string" ? value : value.toString();
	const [whole = "0", fraction = ""] = raw.split(".");
	return `₱${groupDigits(whole)}.${fraction.slice(0, 2).padEnd(2, "0")}`;
}

/** Digits + separators only, for a live-formatted text input (no currency sign). */
export function formatPesoInput(raw: string): string {
	const cleaned = raw.replace(/[^\d.]/g, "");
	const firstDot = cleaned.indexOf(".");
	const whole =
		firstDot === -1 ? cleaned : cleaned.slice(0, firstDot);
	const fraction =
		firstDot === -1
			? null
			: cleaned.slice(firstDot + 1).replace(/\./g, "").slice(0, 2);
	const grouped = groupDigits(whole.replace(/^0+(?=\d)/, ""));
	return fraction === null ? grouped : `${grouped}.${fraction}`;
}

/** Percentage stored as Decimal(5,2) -> "62.50%". */
export function formatPercentage(value: { toString(): string } | string): string {
	const raw = typeof value === "string" ? value : value.toString();
	const [whole = "0", fraction = ""] = raw.split(".");
	return `${whole}.${fraction.slice(0, 2).padEnd(2, "0")}%`;
}
