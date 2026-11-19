/**
 * Multi-file document upload, client side. Pure: no React and no server import,
 * so the rules are tested in Node and the component stays thin.
 *
 * Each file becomes its own document and is sent ONE AT A TIME through the
 * unchanged `uploadDocument` Server Action. Sequential on purpose:
 *  - the server allows two uploads per process, so a parallel batch would
 *    mostly be refused as "busy";
 *  - the first file may create the project from its title, and every later
 *    file must find that project rather than race to create a second one;
 *  - every file keeps its own `operationId`, so retrying a file whose result
 *    never arrived is recognised by the server instead of saved twice.
 *
 * Client checks here are a courtesy. The server inspects, scans and decides.
 */

import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments";
import type { ActionState } from "@/lib/types/forms";

export const MAX_FILES_PER_BATCH = 20;
export const MAX_TITLE_LENGTH = 180;
export const MAX_PROJECT_TITLE_LENGTH = 200;
const ACCEPTED_NAME = /\.(pdf|jpe?g|png|webp|docx|xlsx|pptx|zip)$/i;
/** The `accept` attribute for every file picker; the server still decides. */
export const ACCEPTED_FILES = ".pdf,.docx,.xlsx,.pptx,.jpg,.jpeg,.png,.webp,.zip";

export type QueueStatus = "ready" | "uploading" | "saved" | "failed";

export type QueueItem = {
	/** Name, size and modification time: the same file chosen twice is one item. */
	key: string;
	file: File;
	title: string;
	operationId: string;
	status: QueueStatus;
	message?: string;
};

export const UNCONFIRMED_MESSAGE =
	"This upload could not be confirmed. Check the project's documents before retrying. If your session expired, sign in again.";

export function defaultTitle(filename: string): string {
	return filename.replace(/\.[^.]+$/, "").trim().slice(0, MAX_TITLE_LENGTH);
}

export function fileProblem(file: File): string | null {
	if (!file.size || file.size > MAX_ATTACHMENT_BYTES) return "empty or larger than 20 MiB";
	if (!ACCEPTED_NAME.test(file.name)) return "not a PDF, Word, Excel, PowerPoint, image or ZIP file";
	return null;
}

function keyOf(file: File): string {
	return `${file.name}:${file.size}:${file.lastModified}`;
}

/** Adds files to the queue, skipping repeats and explaining every refusal. */
export function addFiles(
	queue: readonly QueueItem[],
	files: Iterable<File>,
	newOperationId: () => string,
): { queue: QueueItem[]; rejected: string[] } {
	const next = [...queue];
	const rejected: string[] = [];
	const seen = new Set(queue.map((item) => item.key));
	for (const file of files) {
		const key = keyOf(file);
		if (seen.has(key)) continue;
		const problem = fileProblem(file);
		if (problem) {
			rejected.push(`${file.name}: ${problem}.`);
			continue;
		}
		if (next.length >= MAX_FILES_PER_BATCH) {
			rejected.push(`${file.name}: at most ${MAX_FILES_PER_BATCH} files can be uploaded at once.`);
			continue;
		}
		seen.add(key);
		next.push({ key, file, title: defaultTitle(file.name), operationId: newOperationId(), status: "ready" });
	}
	return { queue: next, rejected };
}

/** What stops the batch from being sent, or null when it can go. */
export function queueProblem(projectTitle: string, queue: readonly QueueItem[]): string | null {
	const project = projectTitle.trim();
	if (!project || project.length > MAX_PROJECT_TITLE_LENGTH) return "Enter a project title of 1–200 characters.";
	if (!queue.some((item) => item.status !== "saved")) return "Choose at least one document to upload.";
	if (queue.some((item) => item.status !== "saved" && (!item.title.trim() || item.title.length > MAX_TITLE_LENGTH)))
		return "Give every document a title of 1–180 characters.";
	return null;
}

/** The exact fields `uploadDocument` reads for a new document. */
export function uploadFormData(
	item: QueueItem,
	context: { projectId?: string; projectTitle: string; description?: string },
): FormData {
	const data = new FormData();
	data.set("projectId", context.projectId ?? "");
	data.set("documentId", "");
	data.set("expectedVersion", "0");
	data.set("operationId", item.operationId);
	data.set("projectTitle", context.projectTitle.trim());
	data.set("title", item.title.trim());
	data.set("description", context.description?.trim() ?? "");
	data.set("file", item.file, item.file.name);
	return data;
}

/**
 * Sends every unsaved item in order. A refusal from the server marks that file
 * failed and moves on: one bad file must not block the rest. A THROWN error
 * (lost connection, expired session) stops the batch, because every later file
 * would fail the same way; untouched files stay ready for a retry.
 */
export async function sendQueue(
	queue: readonly QueueItem[],
	send: (item: QueueItem) => Promise<ActionState>,
	update: (key: string, patch: Partial<QueueItem>) => void,
): Promise<{ saved: number; failed: number; stopped: boolean }> {
	let saved = 0;
	let failed = 0;
	for (const item of queue) {
		if (item.status === "saved") continue;
		update(item.key, { status: "uploading", message: undefined });
		let result: ActionState;
		try {
			result = await send(item);
		} catch {
			update(item.key, { status: "failed", message: UNCONFIRMED_MESSAGE });
			return { saved, failed: failed + 1, stopped: true };
		}
		if (result.ok) {
			saved++;
			update(item.key, { status: "saved", message: result.message ?? "File saved." });
		} else {
			failed++;
			update(item.key, { status: "failed", message: result.formError ?? "The file could not be saved." });
		}
	}
	return { saved, failed, stopped: false };
}

/* =============================================================================
   WHICH PROJECT WILL THIS LAND IN?
   ============================================================================= */

export type UploadTarget = { name: string; status: "ONGOING" | "COMPLETED" | "ARCHIVED" };
export type ProjectMatch =
	| { kind: "empty" }
	| { kind: "existing"; name: string }
	| { kind: "archived"; name: string }
	| { kind: "new"; suggestions: string[] };

/**
 * Mirror of the database's `twd_project_title()`: NFC, whitespace collapsed,
 * trimmed, lower-cased. The server is still the one that decides; this only
 * lets the form say what it is about to decide, so a typo is caught while it
 * is still a typo and not a second project.
 */
export function projectTitleKey(value: string): string {
	return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Exact identity, as the server matches. When nothing matches, offers up to
 * three existing projects that share a word of three or more letters with
 * what was typed — "Did you mean…" is the cheapest moment to stop a duplicate.
 */
export function matchProjectTitle(input: string, targets: readonly UploadTarget[]): ProjectMatch {
	const key = projectTitleKey(input);
	if (!key) return { kind: "empty" };
	const exact = targets.find((target) => projectTitleKey(target.name) === key);
	if (exact) return exact.status === "ARCHIVED" ? { kind: "archived", name: exact.name } : { kind: "existing", name: exact.name };
	const words = key.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3);
	const suggestions = words.length
		? targets
				.filter((target) => target.status !== "ARCHIVED")
				.map((target) => ({ name: target.name, score: words.filter((word) => projectTitleKey(target.name).includes(word)).length }))
				.filter((candidate) => candidate.score > 0)
				.sort((a, b) => b.score - a.score)
				.slice(0, 3)
				.map((candidate) => candidate.name)
		: [];
	return { kind: "new", suggestions };
}
