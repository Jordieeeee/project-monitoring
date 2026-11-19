/*
  Pure rules for the in-app file viewer (components/file-preview-*.tsx).
  No DOM, no network — so they can be unit-tested under Node.

  The viewer reads Office files in the browser. These helpers are the parts
  of that which are easy to get subtly wrong: which viewer a type gets, how a
  relationship target resolves to a part inside the package, and how Excel
  stores dates.
*/

export type PreviewKind = "pdf" | "image" | "word" | "excel" | "powerpoint" | "zip";

const KIND_BY_MIME: Record<string, PreviewKind> = {
	"application/pdf": "pdf",
	"image/jpeg": "image",
	"image/png": "image",
	"image/webp": "image",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "excel",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation": "powerpoint",
	"application/zip": "zip",
};

/** Which viewer a stored file gets, or null when there is none (it downloads). */
export function previewKindOf(mimeType: string): PreviewKind | null {
	return KIND_BY_MIME[mimeType] ?? null;
}

/** PDF and images are drawn by the browser itself; the rest are read by the app. */
export function browserRenders(kind: PreviewKind): boolean {
	return kind === "pdf" || kind === "image";
}

/**
 * Resolves an OOXML relationship target against the folder of the part that
 * owns the relationship. `("ppt/slides", "../media/image1.png")` →
 * `"ppt/media/image1.png"`; a leading "/" is package-absolute.
 */
export function resolvePart(baseDir: string, target: string): string {
	const parts = target.startsWith("/") ? [] : baseDir.split("/").filter(Boolean);
	for (const segment of target.split("/")) {
		if (!segment || segment === ".") continue;
		if (segment === "..") parts.pop();
		else parts.push(segment);
	}
	return parts.join("/");
}

/** "A1" → 0, "Z9" → 25, "AA3" → 26. Returns -1 for anything that is not a cell reference. */
export function columnIndex(cellRef: string): number {
	const letters = /^([A-Z]+)\d*$/i.exec(cellRef)?.[1];
	if (!letters) return -1;
	let index = 0;
	for (const letter of letters.toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64);
	return index - 1;
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnLabel(index: number): string {
	let label = "";
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
	return label;
}

/** Excel's built-in number formats that are dates or times. */
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/**
 * Whether a cell's number format displays a date/time. Quoted literals,
 * escaped characters and bracketed sections ([Red], [$-409]) are removed
 * first so "0.00 \"days\"" is not mistaken for a date.
 */
export function isDateFormat(numFmtId: number, formatCode?: string): boolean {
	if (BUILTIN_DATE_FORMATS.has(numFmtId)) return true;
	if (!formatCode) return false;
	const bare = formatCode.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
	return /[dmyhs]/i.test(bare) && !/^general$/i.test(bare.trim());
}

/**
 * An Excel serial date as a UTC instant. Day 0 is 1899-12-30 (which absorbs
 * Excel's fictitious 29 Feb 1900 for every date after it); workbooks saved
 * with the 1904 date system count from 1904-01-01.
 */
export function excelSerialToDate(serial: number, date1904 = false): Date {
	const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
	return new Date(epoch + Math.round(serial * 86_400_000));
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });

/**
 * Text for a numeric cell. Not a full Excel format engine: dates, percentages
 * and plain numbers are shown readably; currency and custom formats show the
 * underlying number.
 */
export function formatNumericCell(raw: string, numFmtId: number, formatCode: string | undefined, date1904: boolean): string {
	const value = Number(raw);
	if (!Number.isFinite(value)) return raw;
	if (isDateFormat(numFmtId, formatCode)) {
		const date = excelSerialToDate(value, date1904);
		return Number.isInteger(value) ? DATE.format(date) : DATE_TIME.format(date);
	}
	const percent = numFmtId === 9 || numFmtId === 10 || /%/.test(formatCode?.replace(/"[^"]*"/g, "") ?? "");
	return percent ? `${NUMBER.format(value * 100)}%` : NUMBER.format(value);
}

/** Image types an <img> can draw. EMF/WMF/TIFF inside Office files are skipped. */
export const DRAWABLE_IMAGE: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	bmp: "image/bmp",
	svg: "image/svg+xml",
};
