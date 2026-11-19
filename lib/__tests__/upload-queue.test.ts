import { describe, expect, it, vi } from "vitest";

import {
	addFiles,
	defaultTitle,
	matchProjectTitle,
	projectTitleKey,
	MAX_FILES_PER_BATCH,
	queueProblem,
	sendQueue,
	UNCONFIRMED_MESSAGE,
	uploadFormData,
	type QueueItem,
} from "@/lib/upload-queue";

let counter = 0;
const nextId = () => `op-${++counter}`;
const file = (name: string, size = 10, lastModified = 1) =>
	new File([new Uint8Array(size)], name, { lastModified });

describe("building the queue", () => {
	it("titles each file from its name without the extension", () => {
		expect(defaultTitle("October site report.final.pdf")).toBe("October site report.final");
		expect(defaultTitle(`${"a".repeat(300)}.pdf`)).toHaveLength(180);
	});

	it("gives every file its own operation id and skips the same file chosen twice", () => {
		const first = addFiles([], [file("a.pdf"), file("b.docx")], nextId);
		const again = addFiles(first.queue, [file("a.pdf"), file("c.xlsx")], nextId);
		expect(again.queue.map((item) => item.file.name)).toEqual(["a.pdf", "b.docx", "c.xlsx"]);
		expect(new Set(again.queue.map((item) => item.operationId)).size).toBe(3);
	});

	it("treats two different files with the same name as two documents", () => {
		const { queue } = addFiles([], [file("report.pdf", 10, 1), file("report.pdf", 12, 2)], nextId);
		expect(queue).toHaveLength(2);
	});

	it("explains every refused file and keeps the good ones", () => {
		const { queue, rejected } = addFiles(
			[],
			[file("ok.pdf"), file("empty.pdf", 0), file("big.pdf", 20 * 1024 * 1024 + 1), file("tool.exe"), file("old.doc")],
			nextId,
		);
		expect(queue.map((item) => item.file.name)).toEqual(["ok.pdf"]);
		expect(rejected).toHaveLength(4);
		expect(rejected[2]).toMatch(/^tool\.exe: not a PDF/);
	});

	it(`caps a batch at ${MAX_FILES_PER_BATCH} files`, () => {
		const many = Array.from({ length: MAX_FILES_PER_BATCH + 2 }, (_, i) => file(`f${i}.pdf`));
		const { queue, rejected } = addFiles([], many, nextId);
		expect(queue).toHaveLength(MAX_FILES_PER_BATCH);
		expect(rejected).toHaveLength(2);
	});
});

describe("validating before sending", () => {
	const [item] = addFiles([], [file("a.pdf")], nextId).queue;
	it("requires a project title and a title for every unsaved file", () => {
		expect(queueProblem(" ", [item])).toMatch(/project title/);
		expect(queueProblem("Balete", [{ ...item, title: "  " }])).toMatch(/every document/);
		expect(queueProblem("Balete", [])).toMatch(/at least one/);
		expect(queueProblem("Balete", [item])).toBeNull();
	});
	it("ignores already-saved files", () => {
		expect(queueProblem("Balete", [{ ...item, status: "saved", title: "" }])).toMatch(/at least one/);
	});
});

describe("the fields sent for each file", () => {
	it("match what uploadDocument reads for a new document", () => {
		const [item] = addFiles([], [file("plan.pdf")], nextId).queue;
		const data = uploadFormData({ ...item, title: "  Site plan " }, { projectId: "p1", projectTitle: " Balete " });
		expect(Object.fromEntries([...data.entries()].filter(([key]) => key !== "file"))).toEqual({
			projectId: "p1",
			documentId: "",
			expectedVersion: "0",
			operationId: item.operationId,
			projectTitle: "Balete",
			title: "Site plan",
			description: "",
		});
		expect((data.get("file") as File).name).toBe("plan.pdf");
	});
});

describe("sending the queue", () => {
	function harness(items: QueueItem[]) {
		const state = new Map(items.map((item) => [item.key, { ...item }]));
		const update = (key: string, patch: Partial<QueueItem>) => state.set(key, { ...state.get(key)!, ...patch });
		return { state, update };
	}
	const items = () => addFiles([], [file("1.pdf"), file("2.pdf"), file("3.pdf")], nextId).queue;

	it("sends one at a time, in order, and keeps going past a refused file", async () => {
		const queue = items();
		const { state, update } = harness(queue);
		let inFlight = 0;
		const send = vi.fn(async (item: QueueItem) => {
			inFlight++;
			expect(inFlight).toBe(1);
			await Promise.resolve();
			inFlight--;
			return item.file.name === "2.pdf" ? { ok: false, formError: "The safety check rejected this file." } : { ok: true, message: "Document saved." };
		});
		const result = await sendQueue(queue, send, update);
		expect(send.mock.calls.map(([item]) => item.file.name)).toEqual(["1.pdf", "2.pdf", "3.pdf"]);
		expect(result).toEqual({ saved: 2, failed: 1, stopped: false });
		expect([...state.values()].map((item) => item.status)).toEqual(["saved", "failed", "saved"]);
		expect(state.get(queue[1].key)!.message).toBe("The safety check rejected this file.");
	});

	it("stops on a lost connection and leaves the rest ready to retry", async () => {
		const queue = items();
		const { state, update } = harness(queue);
		const send = vi.fn(async (item: QueueItem) => {
			if (item.file.name === "2.pdf") throw new Error("network");
			return { ok: true };
		});
		expect(await sendQueue(queue, send, update)).toEqual({ saved: 1, failed: 1, stopped: true });
		expect([...state.values()].map((item) => item.status)).toEqual(["saved", "failed", "ready"]);
		expect(state.get(queue[1].key)!.message).toBe(UNCONFIRMED_MESSAGE);
	});

	it("retries only unsaved files, with their original operation ids", async () => {
		const queue = items().map((item, i) => (i === 0 ? { ...item, status: "saved" as const } : { ...item, status: "failed" as const }));
		const { update } = harness(queue);
		const send = vi.fn(async (_item: QueueItem) => ({ ok: true }));
		await sendQueue(queue, send, update);
		expect(send.mock.calls.map(([item]) => item.operationId)).toEqual([queue[1].operationId, queue[2].operationId]);
	});
});

describe("matching a typed project title before upload", () => {
	const targets = [
		{ name: "Pump station rehabilitation — Poblacion 3", status: "ONGOING" as const },
		{ name: "Water treatment facility upgrade", status: "ARCHIVED" as const },
		{ name: "Leak detection programme 2026", status: "COMPLETED" as const },
	];
	it("matches the way the database does: case, spacing and Unicode form do not matter", () => {
		expect(matchProjectTitle("  pump STATION   rehabilitation — poblacion 3 ", targets)).toEqual({ kind: "existing", name: targets[0].name });
		expect(projectTitleKey("Café")).toBe(projectTitleKey("Café"));
	});
	it("says when the matching project is archived, because the upload would be refused", () => {
		expect(matchProjectTitle("water treatment facility upgrade", targets)).toEqual({ kind: "archived", name: targets[1].name });
	});
	it("offers close existing projects for a title that would create a new one", () => {
		const match = matchProjectTitle("Pump station rehab Poblacion", targets);
		expect(match.kind).toBe("new");
		expect(match.kind === "new" && match.suggestions).toEqual([targets[0].name]);
	});
	it("never suggests archived projects, and treats blank input as no choice yet", () => {
		expect(matchProjectTitle("water treatment plant", targets)).toEqual({ kind: "new", suggestions: [] });
		expect(matchProjectTitle("   ", targets)).toEqual({ kind: "empty" });
	});
});
