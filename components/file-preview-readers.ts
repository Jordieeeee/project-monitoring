/*
  Reads Excel, PowerPoint and ZIP files in the browser for the file viewer.
  Loaded with a dynamic import() from file-preview-views.tsx, so JSZip only
  reaches a browser that actually opens one of these files.

  Everything returned is plain data (strings, numbers, Blobs) that React
  renders as text — nothing from a file is ever inserted as HTML. Word files
  go through docx-preview instead, inside a sandboxed frame (see the views).
*/
import JSZip from "jszip";

import { columnIndex, DRAWABLE_IMAGE, formatNumericCell, resolvePart } from "@/lib/file-preview";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PRESENTATION = "http://schemas.openxmlformats.org/presentationml/2006/main";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Large sheets are cut here; the viewer says so and points at Download. */
export const MAX_ROWS = 1000;
export const MAX_COLUMNS = 60;

export class UnreadableFileError extends Error {}

async function open(bytes: ArrayBuffer) {
	try {
		return await JSZip.loadAsync(bytes);
	} catch {
		throw new UnreadableFileError("The file is damaged, password-protected or not what its name says.");
	}
}

async function xml(zip: JSZip, path: string): Promise<Document | null> {
	const text = await zip.file(path)?.async("string");
	if (text === undefined) return null;
	const doc = new DOMParser().parseFromString(text, "application/xml");
	return doc.getElementsByTagName("parsererror").length ? null : doc;
}

const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const relsPathOf = (path: string) => `${dirOf(path)}/_rels/${path.slice(path.lastIndexOf("/") + 1)}.rels`;

/** Relationship id → package path, for one part. */
async function relationships(zip: JSZip, partPath: string): Promise<Map<string, string>> {
	const doc = await xml(zip, relsPathOf(partPath));
	const map = new Map<string, string>();
	if (!doc) return map;
	for (const rel of Array.from(doc.getElementsByTagNameNS(RELS, "Relationship"))) {
		if (rel.getAttribute("TargetMode") === "External") continue;
		const id = rel.getAttribute("Id");
		const target = rel.getAttribute("Target");
		if (id && target) map.set(id, resolvePart(dirOf(partPath), target));
	}
	return map;
}

const textOf = (node: Element, ns: string) =>
	Array.from(node.getElementsByTagNameNS(ns, "t"))
		// Phonetic guides (<rPh>) repeat the text in another script; Excel does not show them.
		.filter((t) => t.parentElement?.localName !== "rPh")
		.map((t) => t.textContent ?? "")
		.join("");

// ── Excel ───────────────────────────────────────────────────────────────────

export type Cell = { text: string; numeric: boolean };
export type Sheet = { name: string; rows: Cell[][]; columns: number; truncated: boolean };

export async function readWorkbook(bytes: ArrayBuffer): Promise<Sheet[]> {
	const zip = await open(bytes);
	const workbook = await xml(zip, "xl/workbook.xml");
	if (!workbook) throw new UnreadableFileError("This is not a readable Excel workbook.");
	const date1904 = ["1", "true"].includes(workbook.getElementsByTagNameNS(MAIN, "workbookPr")[0]?.getAttribute("date1904") ?? "");
	const rels = await relationships(zip, "xl/workbook.xml");

	const sharedDoc = await xml(zip, "xl/sharedStrings.xml");
	const shared = sharedDoc ? Array.from(sharedDoc.getElementsByTagNameNS(MAIN, "si")).map((si) => textOf(si, MAIN)) : [];

	// Style index → number format (id + custom code), which is what says "this number is a date".
	const styles = await xml(zip, "xl/styles.xml");
	const codes = new Map<number, string>();
	const formats: { id: number; code?: string }[] = [];
	if (styles) {
		for (const fmt of Array.from(styles.getElementsByTagNameNS(MAIN, "numFmt"))) codes.set(Number(fmt.getAttribute("numFmtId")), fmt.getAttribute("formatCode") ?? "");
		const cellXfs = styles.getElementsByTagNameNS(MAIN, "cellXfs")[0];
		for (const xf of Array.from(cellXfs?.getElementsByTagNameNS(MAIN, "xf") ?? [])) {
			const id = Number(xf.getAttribute("numFmtId") ?? 0);
			formats.push({ id, code: codes.get(id) });
		}
	}

	const sheets: Sheet[] = [];
	for (const entry of Array.from(workbook.getElementsByTagNameNS(MAIN, "sheet"))) {
		const name = entry.getAttribute("name") ?? `Sheet ${sheets.length + 1}`;
		const path = rels.get(entry.getAttributeNS(OFFICE_RELS, "id") ?? "");
		const doc = path ? await xml(zip, path) : null;
		if (!doc) continue; // a chart sheet or a missing part: nothing tabular to show
		const rows: Cell[][] = [];
		let columns = 0;
		let truncated = false;
		for (const row of Array.from(doc.getElementsByTagNameNS(MAIN, "row"))) {
			const rowNumber = Number(row.getAttribute("r") ?? rows.length + 1);
			if (rowNumber > MAX_ROWS) {
				truncated = true;
				break;
			}
			const cells: Cell[] = [];
			let position = 0;
			for (const c of Array.from(row.getElementsByTagNameNS(MAIN, "c"))) {
				const ref = c.getAttribute("r");
				const column = ref ? columnIndex(ref) : position;
				position = column + 1;
				if (column < 0) continue;
				if (column >= MAX_COLUMNS) {
					truncated = true;
					continue;
				}
				const type = c.getAttribute("t");
				const raw = c.getElementsByTagNameNS(MAIN, "v")[0]?.textContent ?? "";
				let cell: Cell;
				if (type === "s") cell = { text: shared[Number(raw)] ?? "", numeric: false };
				else if (type === "inlineStr") cell = { text: textOf(c, MAIN), numeric: false };
				else if (type === "b") cell = { text: raw === "1" ? "TRUE" : "FALSE", numeric: false };
				else if (type === "str" || type === "e") cell = { text: raw, numeric: false };
				else if (raw === "") continue;
				else {
					const format = formats[Number(c.getAttribute("s") ?? 0)] ?? { id: 0 };
					cell = { text: formatNumericCell(raw, format.id, format.code, date1904), numeric: true };
				}
				cells[column] = cell;
				columns = Math.max(columns, column + 1);
			}
			rows[rowNumber - 1] = cells;
		}
		// Rows Excel omitted (blank) become empty arrays, so row numbers stay true.
		sheets.push({ name, rows: Array.from(rows, (r) => r ?? []), columns, truncated });
	}
	if (!sheets.length) throw new UnreadableFileError("This workbook has no sheets with cells to show.");
	return sheets;
}

// ── PowerPoint ──────────────────────────────────────────────────────────────

export type Slide = { title: string; paragraphs: string[]; images: Blob[]; skippedImages: number };

export async function readPresentation(bytes: ArrayBuffer): Promise<Slide[]> {
	const zip = await open(bytes);
	const presentation = await xml(zip, "ppt/presentation.xml");
	if (!presentation) throw new UnreadableFileError("This is not a readable PowerPoint presentation.");
	const rels = await relationships(zip, "ppt/presentation.xml");

	const slides: Slide[] = [];
	for (const id of Array.from(presentation.getElementsByTagNameNS(PRESENTATION, "sldId"))) {
		const path = rels.get(id.getAttributeNS(OFFICE_RELS, "id") ?? "");
		const doc = path ? await xml(zip, path) : null;
		if (!path || !doc) continue;
		const slideRels = await relationships(zip, path);

		let title = "";
		const paragraphs: string[] = [];
		for (const shape of Array.from(doc.getElementsByTagNameNS(PRESENTATION, "sp"))) {
			const placeholder = shape.getElementsByTagNameNS(PRESENTATION, "ph")[0]?.getAttribute("type");
			const lines = Array.from(shape.getElementsByTagNameNS(DRAWING, "p"))
				.map((p) => textOf(p, DRAWING).trim())
				.filter(Boolean);
			if (!title && (placeholder === "title" || placeholder === "ctrTitle")) title = lines.join(" ");
			else paragraphs.push(...lines);
		}
		// Tables live in graphic frames, not shapes.
		for (const table of Array.from(doc.getElementsByTagNameNS(DRAWING, "tbl"))) {
			for (const row of Array.from(table.getElementsByTagNameNS(DRAWING, "tr"))) {
				const cells = Array.from(row.getElementsByTagNameNS(DRAWING, "tc")).map((tc) => textOf(tc, DRAWING).trim());
				if (cells.some(Boolean)) paragraphs.push(cells.join("  ·  "));
			}
		}

		const images: Blob[] = [];
		let skippedImages = 0;
		for (const blip of Array.from(doc.getElementsByTagNameNS(DRAWING, "blip"))) {
			const target = slideRels.get(blip.getAttributeNS(OFFICE_RELS, "embed") ?? "");
			const type = DRAWABLE_IMAGE[target?.split(".").pop()?.toLowerCase() ?? ""];
			const file = target ? zip.file(target) : null;
			if (!type || !file) {
				skippedImages += 1;
				continue;
			}
			images.push(new Blob([await file.async("arraybuffer")], { type }));
		}
		slides.push({ title, paragraphs, images, skippedImages });
	}
	if (!slides.length) throw new UnreadableFileError("This presentation has no slides.");
	return slides;
}

// ── ZIP ─────────────────────────────────────────────────────────────────────

export type ArchiveEntry = { path: string; folder: boolean; size: number | null; modified: Date };

/**
 * Lists a ZIP's contents from its central directory. Nothing is decompressed,
 * so a "zip bomb" costs nothing to list.
 */
export async function readArchive(bytes: ArrayBuffer): Promise<ArchiveEntry[]> {
	const zip = await open(bytes);
	const entries: ArchiveEntry[] = [];
	zip.forEach((path, entry) => {
		// JSZip keeps the central directory's size only on an internal field; absent → unknown.
		const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
		entries.push({ path, folder: entry.dir, size: typeof size === "number" ? size : null, modified: entry.date });
	});
	// Many tools omit folder entries ("a/b/c.png" with no "a/b/"); add them so the
	// indented list always has a parent row to hang from.
	const listed = new Set(entries.map((e) => e.path));
	for (const entry of [...entries]) {
		const parts = entry.path.split("/").filter(Boolean);
		for (let depth = 1; depth < parts.length; depth++) {
			const folder = `${parts.slice(0, depth).join("/")}/`;
			if (listed.has(folder)) continue;
			listed.add(folder);
			entries.push({ path: folder, folder: true, size: null, modified: entry.modified });
		}
	}
	return entries.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}
