/**
 * What may be attached to a progress report, and how it is named.
 *
 * ⚠ SECURITY-CRITICAL AND PURE. Nothing here touches the database, the network
 * or a secret, so the same rules run in the browser (as UX) and on the server
 * (as the decision). The server call is the only one that counts: a client-side
 * check is a courtesy to the submitter, never a control.
 *
 * Unlike `lib/report-fields.ts`, nothing in this file depends on the client's
 * unanswered questions about reporting periods or units (CLAUDE.md §8) — a
 * supporting file uploads identically whether SLW reports percentages or metres
 * of pipe.
 */

export type AttachmentKind = "pdf" | "image" | "spreadsheet" | "document" | "presentation" | "archive";

export type AllowedType = {
	/** Exact MIME type, lowercase. Matched exactly — no prefix matching. */
	mime: string;
	/** Canonical extension, including the dot. The storage path uses THIS. */
	extension: string;
	label: string;
	kind: AttachmentKind;
};

/**
 * The allowlist.
 *
 * Included, and why:
 * - PDF — how a signed accomplishment report or certification actually arrives.
 * - JPEG / PNG / WebP — site photographs, the second most common evidence.
 * - XLSX / XLS — SLW's current accomplishment report is almost certainly a
 *   spreadsheet (CLAUDE.md §8 question 2 is still open on its contents).
 * - DOCX / DOC — narrative reports and transmittal letters.
 *
 * - PPTX — presentations to the board (added 2026-11-19).
 * - ZIP — added 2026-11-19 at TWD's request, as DOWNLOAD-ONLY: ClamAV scans
 *   every member (recursion, size and encryption limits are alerts, so a bomb
 *   or a password-protected archive is refused), but nothing inside is
 *   previewed, described or individually validated.
 *
 * Deliberately EXCLUDED, and why:
 * - SVG — an SVG is a script container. Rendered inline it is stored XSS.
 * - HTML / XML — same reason.
 * - RAR, 7z and every other archive format — ClamAV's support for them varies
 *   by build, and one archive format is enough.
 * - Anything executable, and every type not named above. This is an allowlist,
 *   so silence means refusal.
 */
export const ALLOWED_TYPES: readonly AllowedType[] = [
	{ mime: "application/pdf", extension: ".pdf", label: "PDF", kind: "pdf" },
	{ mime: "image/jpeg", extension: ".jpg", label: "JPEG image", kind: "image" },
	{ mime: "image/png", extension: ".png", label: "PNG image", kind: "image" },
	{ mime: "image/webp", extension: ".webp", label: "WebP image", kind: "image" },
	{
		mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		extension: ".xlsx",
		label: "Excel workbook",
		kind: "spreadsheet",
	},
	{
		mime: "application/vnd.ms-excel",
		extension: ".xls",
		label: "Excel workbook (legacy)",
		kind: "spreadsheet",
	},
	{
		mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		extension: ".docx",
		label: "Word document",
		kind: "document",
	},
	{
		mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
		extension: ".pptx",
		label: "PowerPoint presentation",
		kind: "presentation",
	},
	{ mime: "application/zip", extension: ".zip", label: "ZIP archive", kind: "archive" },
	{
		mime: "application/msword",
		extension: ".doc",
		label: "Word document (legacy)",
		kind: "document",
	},
] as const;

const BY_MIME = new Map(ALLOWED_TYPES.map((type) => [type.mime, type]));

/**
 * 20 MB.
 *
 * A scanned multi-page accomplishment report with site photographs runs roughly
 * 5–15 MB; 20 MB clears that with headroom. It is also the ceiling on what a
 * Server Action buffers in memory, which is why it is not higher — see
 * `serverActions.bodySizeLimit` in `next.config.ts`, which must stay above this
 * value to leave room for multipart overhead.
 */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

/** A bound on one report's evidence set, so a loop cannot fill the bucket. */
export const MAX_ATTACHMENTS_PER_REPORT = 20;

/** Display filenames are truncated to this before they are stored. */
export const MAX_FILENAME_LENGTH = 180;

/** The `accept` attribute for the file input. UX only — never a control. */
export const ATTACHMENT_ACCEPT = ALLOWED_TYPES.map((type) => type.mime).join(",");

/** Human list of what is allowed, for the upload hint. */
export const ALLOWED_TYPES_SUMMARY = "PDF, JPEG, PNG, WebP, Excel and Word";

export function allowedTypeFor(mime: string): AllowedType | null {
	// A browser may send `text/plain; charset=utf-8`; compare the type alone.
	const bare = mime.split(";")[0]?.trim().toLowerCase() ?? "";
	return BY_MIME.get(bare) ?? null;
}

export function kindFor(mime: string): AttachmentKind {
	return allowedTypeFor(mime)?.kind ?? "document";
}

export function typeLabelFor(mime: string): string {
	return allowedTypeFor(mime)?.label ?? mime;
}

/**
 * Which types are safe to hand a browser for inline rendering.
 *
 * PDFs and raster images render without executing anything, and the storage
 * host is a different origin from the app, so nothing inline can reach an app
 * cookie. Office documents are served as a download because no browser renders
 * them anyway. Nothing scriptable is on the allowlist in the first place, so
 * this is the second lock, not the first.
 */
export function isInlineSafe(mime: string): boolean {
	const kind = allowedTypeFor(mime)?.kind;
	return kind === "pdf" || kind === "image";
}

/**
 * A filename fit to store and to render.
 *
 * The client-supplied name is DISPLAY METADATA ONLY — it never reaches the
 * storage path, so path traversal is not a thing this function has to defend
 * against. It still strips directory separators, control characters, leading
 * dots and quotes: the name travels back out in a `Content-Disposition` header
 * and into the audit log, and neither should be steerable from a filename.
 *
 * The canonical extension for the VALIDATED MIME type is appended when the name
 * does not already end in it, so a displayed name can never claim a type the
 * file is not.
 */
export function sanitiseFilename(raw: string, extension: string): string {
	const withoutPath = String(raw ?? "").replace(/^.*[\\/]/, "");
	const cleaned = withoutPath
		.replace(/[\u0000-\u001F\u007F]/g, "")
		.replace(/["';]/g, "")
		.replace(/\s+/g, " ")
		.replace(/^[.\s]+/, "")
		.trim();

	const base = cleaned.slice(0, MAX_FILENAME_LENGTH).trim() || "attachment";
	return base.toLowerCase().endsWith(extension) ? base : `${base}${extension}`;
}

/**
 * The storage path.
 *
 * `{orgId}/{projectId}/{reportId}/{attachmentId}{extension}`
 *
 * Every segment is a server-side identifier: the organisation that filed the
 * report, the project, the report, and the attachment's own primary key. The
 * client-supplied filename appears nowhere in it, so there is no traversal
 * surface and no collision between two files of the same name.
 *
 * Scoping by org and report is defence in depth. Access is already decided
 * per-row against the parent report before any URL is signed; the path means a
 * leaked location is at least inert outside the one report it belongs to, and
 * makes an audit of "what does SLW have in this bucket" a prefix listing.
 *
 * The extension comes from the validated MIME type, never from the upload.
 */
const SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;

export function storagePathFor(input: {
	orgId: string;
	projectId: string;
	reportId: string;
	attachmentId: string;
	extension: string;
}): string {
	const segments = [
		input.orgId,
		input.projectId,
		input.reportId,
		input.attachmentId,
	];
	for (const segment of segments) {
		if (!SEGMENT_PATTERN.test(segment)) {
			throw new Error("Refusing to build a storage path from an unexpected id.");
		}
	}
	if (!ALLOWED_TYPES.some((type) => type.extension === input.extension)) {
		throw new Error("Refusing to build a storage path with an unknown extension.");
	}
	return `${segments.join("/")}${input.extension}`;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type UploadCandidate = {
	name: string;
	/** The browser's claim about the type. Checked, never trusted as fact. */
	type: string;
	size: number;
};

export type ValidatedUpload = {
	filename: string;
	mime: string;
	extension: string;
	size: number;
	kind: AttachmentKind;
};

export type UploadValidation =
	| { ok: true; value: ValidatedUpload }
	| { ok: false; error: string };

/**
 * Everything that must be true before a byte is written anywhere.
 *
 * Returns a message the submitter can act on rather than throwing: a rejected
 * upload must never look like a system failure, and must never cost them the
 * rest of the form.
 */
export function validateUpload(file: UploadCandidate): UploadValidation {
	if (!file || typeof file.size !== "number") {
		return { ok: false, error: "Choose a file to attach." };
	}
	if (file.size <= 0) {
		return {
			ok: false,
			error: "That file is empty. Check it opens before attaching it.",
		};
	}
	if (file.size > MAX_ATTACHMENT_BYTES) {
		return {
			ok: false,
			error: `That file is ${formatFileSize(file.size)}. The limit is ${formatFileSize(
				MAX_ATTACHMENT_BYTES,
			)} — try compressing it or splitting it up.`,
		};
	}

	const allowed = allowedTypeFor(file.type);
	if (!allowed) {
		return {
			ok: false,
			error: `That file type is not accepted. Attach ${ALLOWED_TYPES_SUMMARY} files.`,
		};
	}

	return {
		ok: true,
		value: {
			filename: sanitiseFilename(file.name, allowed.extension),
			mime: allowed.mime,
			extension: allowed.extension,
			size: file.size,
			kind: allowed.kind,
		},
	};
}

/** 1536 -> "1.5 KB". Binary units, one decimal above a kilobyte. */
export function formatFileSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	const kb = bytes / 1024;
	if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
	const mb = kb / 1024;
	if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
	// The dashboard's storage total passes a gigabyte quickly; "2304 MB" makes
	// the reader do the division.
	const gb = mb / 1024;
	return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
}
