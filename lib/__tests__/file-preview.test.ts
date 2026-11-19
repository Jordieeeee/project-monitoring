import { describe, expect, it } from "vitest";

import {
	browserRenders,
	columnIndex,
	columnLabel,
	excelSerialToDate,
	formatNumericCell,
	isDateFormat,
	previewKindOf,
	resolvePart,
} from "@/lib/file-preview";
import { ACCEPTED_FILES } from "@/lib/upload-queue";
import { FILE_TYPES } from "@/lib/documents";

describe("previewKindOf", () => {
	it("gives every accepted upload type a viewer", () => {
		const mimes = Object.values(FILE_TYPES).flatMap((group) => group.mimes);
		expect(mimes.length).toBeGreaterThan(0);
		for (const mime of mimes) expect(previewKindOf(mime), mime).not.toBeNull();
		// Guards the list above against drifting from what the upload form accepts.
		expect(ACCEPTED_FILES.split(",").sort()).toEqual([".docx", ".jpeg", ".jpg", ".pdf", ".png", ".pptx", ".webp", ".xlsx", ".zip"]);
	});
	it("has no viewer for an unknown type", () => {
		expect(previewKindOf("application/msword")).toBeNull();
		expect(previewKindOf("text/html")).toBeNull();
	});
	it("leaves only PDF and images to the browser", () => {
		expect(browserRenders("pdf")).toBe(true);
		expect(browserRenders("image")).toBe(true);
		expect(browserRenders("word")).toBe(false);
		expect(browserRenders("zip")).toBe(false);
	});
});

describe("resolvePart", () => {
	it("resolves relative and absolute relationship targets", () => {
		expect(resolvePart("ppt/slides", "../media/image1.png")).toBe("ppt/media/image1.png");
		expect(resolvePart("xl", "worksheets/sheet1.xml")).toBe("xl/worksheets/sheet1.xml");
		expect(resolvePart("xl", "/xl/worksheets/sheet2.xml")).toBe("xl/worksheets/sheet2.xml");
		expect(resolvePart("ppt", "./slides/slide1.xml")).toBe("ppt/slides/slide1.xml");
	});
	it("cannot climb out of the package", () => {
		expect(resolvePart("ppt", "../../../etc/passwd")).toBe("etc/passwd");
	});
});

describe("columns", () => {
	it("round-trips letters and indexes", () => {
		expect(columnIndex("A1")).toBe(0);
		expect(columnIndex("Z9")).toBe(25);
		expect(columnIndex("AA3")).toBe(26);
		expect(columnIndex("xfd1048576")).toBe(16383);
		expect(columnIndex("1A")).toBe(-1);
		for (const index of [0, 25, 26, 51, 52, 701, 702, 16383]) expect(columnIndex(columnLabel(index))).toBe(index);
		expect(columnLabel(27)).toBe("AB");
	});
});

describe("Excel dates and numbers", () => {
	it("recognises date formats without mistaking literals for them", () => {
		expect(isDateFormat(14)).toBe(true);
		expect(isDateFormat(164, "dd/mm/yyyy")).toBe(true);
		expect(isDateFormat(165, "[$-409]mmm d, yyyy")).toBe(true);
		expect(isDateFormat(0, "General")).toBe(false);
		expect(isDateFormat(166, '#,##0.00 "days"')).toBe(false);
		expect(isDateFormat(167, '"₱"#,##0.00')).toBe(false);
		expect(isDateFormat(168, "[Red]#,##0")).toBe(false);
	});
	it("converts serials in both date systems", () => {
		expect(excelSerialToDate(45658).toISOString()).toBe("2025-01-01T00:00:00.000Z");
		expect(excelSerialToDate(61).toISOString()).toBe("1900-03-01T00:00:00.000Z");
		expect(excelSerialToDate(0, true).toISOString()).toBe("1904-01-01T00:00:00.000Z");
		expect(excelSerialToDate(45658.5).toISOString()).toBe("2025-01-01T12:00:00.000Z");
	});
	it("formats numeric cells readably", () => {
		expect(formatNumericCell("45658", 14, undefined, false)).toBe("01 Jan 2025");
		expect(formatNumericCell("0.125", 10, undefined, false)).toBe("12.5%");
		expect(formatNumericCell("0.30000000000000004", 0, undefined, false)).toBe("0.3");
		expect(formatNumericCell("1250000", 0, undefined, false)).toBe("1,250,000");
		expect(formatNumericCell("#N/A", 0, undefined, false)).toBe("#N/A");
	});
});
