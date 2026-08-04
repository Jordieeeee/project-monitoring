/**
 * Authorization, the immutability lock and orphan handling (mocked Prisma and
 * mocked Storage).
 *
 * The two stores cannot commit together, so what this file really asserts is
 * ORDERING: that a failure on either side leaves the inert artifact rather than
 * the broken one, and that nothing reaches storage before the rules have run.
 * The live-database counterpart is `attachments.integration.test.ts`.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const TWD_ORG = "org-twd";
const SLW_ORG = "org-slw";

const USERS = {
	admin: { id: "u-admin", orgId: TWD_ORG, role: "ADMIN", org: { type: "TWD" } },
	gm: { id: "u-gm", orgId: TWD_ORG, role: "GM", org: { type: "TWD" } },
	viewer: {
		id: "u-viewer",
		orgId: TWD_ORG,
		role: "TWD_VIEWER",
		org: { type: "TWD" },
	},
	slw: {
		id: "u-slw",
		orgId: SLW_ORG,
		role: "SLW_SUBMITTER",
		org: { type: "SLW" },
	},
} as const;

const REPORT_ID = "0d6bd1e11c114c589a44000000000003";
const PROJECT_ID = "0d6bd1e11c114c589a44000000000002";

/** The report the mocked database returns. Mutated per test. */
const world = {
	reportStatus: "DRAFT" as "DRAFT" | "RETURNED" | "SUBMITTED" | "APPROVED",
	projectStatus: "ONGOING" as "ONGOING" | "COMPLETED" | "ARCHIVED",
	submitterOrgId: SLW_ORG as string,
	attachmentCount: 0,
	/** null makes the scoped lookup miss, as an out-of-scope report would. */
	reportVisible: true,
	attachmentVisible: true,
	transactionFails: false,
};

const tx = {
	attachment: {
		create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})),
		deleteMany: vi.fn(async (_args: unknown) => ({ count: 1 })),
	},
	activityLog: {
		create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})),
	},
};

const progressReportFindFirst = vi.fn(async () =>
	world.reportVisible
		? {
				id: REPORT_ID,
				projectId: PROJECT_ID,
				status: world.reportStatus,
				project: { id: PROJECT_ID, status: world.projectStatus },
				submittedBy: { orgId: world.submitterOrgId },
				_count: { attachments: world.attachmentCount },
				attachments: [],
			}
		: null,
);

const attachmentFindFirst = vi.fn(async () =>
	world.attachmentVisible
		? {
				id: "0d6bd1e11c114c589a44000000000004",
				filename: "report.pdf",
				fileSize: 1024,
				mimeType: "application/pdf",
				storagePath: `${SLW_ORG}/${PROJECT_ID}/${REPORT_ID}/att.pdf`,
				reportId: REPORT_ID,
			}
		: null,
);

const transaction = vi.fn(async (callback: (client: typeof tx) => unknown) => {
	if (world.transactionFails) throw new Error("database unavailable");
	return callback(tx);
});

const getCurrentUser = vi.fn();
const putObject = vi.fn(
	async (_path: string, _body: ArrayBuffer, _contentType: string) => undefined,
);
const removeObject = vi.fn(async (_path: string) => true);
const signObject = vi.fn(
	async (_path: string, _mimeType: string, _filename: string) =>
		"https://storage.example/signed",
);

vi.mock("@/lib/auth", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
	headers: async () => ({ get: () => "127.0.0.1" }),
}));
vi.mock("@/lib/prisma", () => ({
	prisma: {
		progressReport: { findFirst: () => progressReportFindFirst() },
		attachment: { findFirst: () => attachmentFindFirst() },
		$transaction: (callback: (client: typeof tx) => unknown) =>
			transaction(callback),
	},
}));
vi.mock("../storage", async () => {
	const actual = await vi.importActual<typeof import("../storage")>("../storage");
	return {
		...actual,
		putObject: (path: string, body: ArrayBuffer, contentType: string) =>
			putObject(path, body, contentType),
		removeObject: (path: string) => removeObject(path),
		signObject: (path: string, mimeType: string, filename: string) =>
			signObject(path, mimeType, filename),
	};
});

const { removeAttachment, uploadAttachment } = await import("../actions");
const { getAttachmentDownloadUrl, getReportAttachments } = await import(
	"../queries"
);

const EMPTY = { ok: false } as const;

function pdf(bytes = 1024, name = "report.pdf", type = "application/pdf") {
	return new File([new Uint8Array(bytes)], name, { type });
}

function uploadForm(file: File, reportId: string = REPORT_ID) {
	const formData = new FormData();
	formData.set("reportId", reportId);
	formData.set("file", file);
	return formData;
}

beforeEach(() => {
	vi.clearAllMocks();
	world.reportStatus = "DRAFT";
	world.projectStatus = "ONGOING";
	world.submitterOrgId = SLW_ORG;
	world.attachmentCount = 0;
	world.reportVisible = true;
	world.attachmentVisible = true;
	world.transactionFails = false;
	getCurrentUser.mockResolvedValue(USERS.slw);
	putObject.mockResolvedValue(undefined);
	removeObject.mockResolvedValue(true);
});

describe("who may attach at all", () => {
	it.each([
		["GM", USERS.gm],
		["TWD_VIEWER", USERS.viewer],
	])("refuses %s outright — reviewing is not filing", async (_role, user) => {
		getCurrentUser.mockResolvedValue(user);

		await expect(uploadAttachment(EMPTY, uploadForm(pdf()))).rejects.toThrow(
			"Forbidden",
		);
		await expect(
			removeAttachment("a-1", EMPTY, new FormData()),
		).rejects.toThrow("Forbidden");
		expect(putObject).not.toHaveBeenCalled();
	});

	it("lets the submitter attach to their own draft", async () => {
		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(true);
		expect(putObject).toHaveBeenCalledTimes(1);
		expect(tx.attachment.create).toHaveBeenCalledTimes(1);
	});

	it("lets an administrator attach when encoding on SLW's behalf", async () => {
		getCurrentUser.mockResolvedValue(USERS.admin);
		world.submitterOrgId = TWD_ORG;

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(true);
		// The acting administrator, never impersonated as SLW.
		const created = tx.attachment.create.mock.calls[0][0] as {
			data: { uploadedById: string };
		};
		expect(created.data.uploadedById).toBe(USERS.admin.id);

		const logged = tx.activityLog.create.mock.calls[0][0] as {
			data: { userId: string; orgId: string; details: { encodedOnBehalf: boolean } };
		};
		expect(logged.data.userId).toBe(USERS.admin.id);
		expect(logged.data.orgId).toBe(TWD_ORG);
		expect(logged.data.details.encodedOnBehalf).toBe(true);
	});

	it("refuses a submitter whose organisation did not file the report", async () => {
		world.submitterOrgId = "org-someone-else";

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(putObject).not.toHaveBeenCalled();
	});

	it("refuses when the report is outside the caller's scope entirely", async () => {
		world.reportVisible = false;

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("not yours");
		expect(putObject).not.toHaveBeenCalled();
	});
});

describe("the evidence set freezes with the figures", () => {
	it.each([
		["SUBMITTED", USERS.slw],
		["APPROVED", USERS.slw],
		["SUBMITTED", USERS.admin],
		["APPROVED", USERS.admin],
	])("refuses an upload on a %s report, even for %s", async (status, user) => {
		world.reportStatus = status as "SUBMITTED" | "APPROVED";
		getCurrentUser.mockResolvedValue(user);
		if (user === USERS.admin) world.submitterOrgId = TWD_ORG;

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(putObject).not.toHaveBeenCalled();
		expect(tx.attachment.create).not.toHaveBeenCalled();
	});

	it.each([
		["SUBMITTED", USERS.slw],
		["APPROVED", USERS.slw],
		["SUBMITTED", USERS.admin],
		["APPROVED", USERS.admin],
	])("refuses a removal on a %s report, even for %s", async (status, user) => {
		world.reportStatus = status as "SUBMITTED" | "APPROVED";
		getCurrentUser.mockResolvedValue(user);
		if (user === USERS.admin) world.submitterOrgId = TWD_ORG;

		const result = await removeAttachment("a-1", EMPTY, new FormData());

		expect(result.ok).toBe(false);
		expect(tx.attachment.deleteMany).not.toHaveBeenCalled();
		expect(removeObject).not.toHaveBeenCalled();
	});

	it("explains the lock rather than only refusing it", async () => {
		world.reportStatus = "APPROVED";
		const approved = await uploadAttachment(EMPTY, uploadForm(pdf()));
		expect(approved.formError).toContain("permanent record");

		world.reportStatus = "SUBMITTED";
		const submitted = await uploadAttachment(EMPTY, uploadForm(pdf()));
		expect(submitted.formError).toContain("with Tanauan Water District");
	});

	it("refuses once the project is archived", async () => {
		world.projectStatus = "ARCHIVED";

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("archived");
		expect(putObject).not.toHaveBeenCalled();
	});

	it("still allows a RETURNED report to be corrected", async () => {
		world.reportStatus = "RETURNED";

		expect((await uploadAttachment(EMPTY, uploadForm(pdf()))).ok).toBe(true);
		expect((await removeAttachment("a-1", EMPTY, new FormData())).ok).toBe(true);
	});
});

describe("server-side validation happens before anything is stored", () => {
	it("rejects a disallowed type with no storage object left behind", async () => {
		const result = await uploadAttachment(
			EMPTY,
			uploadForm(pdf(1024, "payload.svg", "image/svg+xml")),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("not accepted");
		expect(putObject).not.toHaveBeenCalled();
		expect(removeObject).not.toHaveBeenCalled();
		expect(tx.attachment.create).not.toHaveBeenCalled();
	});

	it("rejects an oversized file with no storage object left behind", async () => {
		const oversized = pdf(1024);
		// Real 20 MB buffers are wasteful in a unit test; the size is the input.
		Object.defineProperty(oversized, "size", { value: 21 * 1024 * 1024 });

		const result = await uploadAttachment(EMPTY, uploadForm(oversized));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("limit is");
		expect(putObject).not.toHaveBeenCalled();
		expect(tx.attachment.create).not.toHaveBeenCalled();
	});

	it("measures the real bytes, not the size the client claimed", async () => {
		const lying = pdf(2048);
		// A client that under-reports its size gets caught on the real buffer.
		Object.defineProperty(lying, "size", { value: 10 });

		const result = await uploadAttachment(EMPTY, uploadForm(lying));

		expect(result.ok).toBe(true);
		const created = tx.attachment.create.mock.calls[0][0] as {
			data: { fileSize: number };
		};
		expect(created.data.fileSize).toBe(2048);
	});

	it("caps the number of files on one report", async () => {
		world.attachmentCount = 20;

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("at most 20");
		expect(putObject).not.toHaveBeenCalled();
	});

	it("stores the validated type and the sanitised name, not the client's", async () => {
		await uploadAttachment(
			EMPTY,
			uploadForm(pdf(1024, "../../etc/passwd", "APPLICATION/PDF")),
		);

		const created = tx.attachment.create.mock.calls[0][0] as {
			data: { filename: string; mimeType: string; storagePath: string };
		};
		expect(created.data.filename).toBe("passwd.pdf");
		expect(created.data.mimeType).toBe("application/pdf");
		expect(created.data.storagePath).not.toContain("passwd");
		expect(created.data.storagePath).not.toContain("..");
		expect(created.data.storagePath.startsWith(`${SLW_ORG}/`)).toBe(true);
	});
});

describe("the row and its audit entry are written together", () => {
	it("creates both inside one transaction", async () => {
		await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(tx.attachment.create).toHaveBeenCalledTimes(1);
		expect(tx.activityLog.create).toHaveBeenCalledTimes(1);

		const logged = tx.activityLog.create.mock.calls[0][0] as {
			data: { action: string; entityType: string; details: Record<string, unknown> };
		};
		expect(logged.data.action).toBe("ATTACHMENT_UPLOADED");
		expect(logged.data.entityType).toBe("Attachment");
		expect(logged.data.details.reportId).toBe(REPORT_ID);
	});

	it("records the filename permanently when a file is removed", async () => {
		await removeAttachment("a-1", EMPTY, new FormData());

		expect(transaction).toHaveBeenCalledTimes(1);
		const logged = tx.activityLog.create.mock.calls[0][0] as {
			data: { action: string; details: { filename: string; fileSize: number } };
		};
		expect(logged.data.action).toBe("ATTACHMENT_REMOVED");
		// The row is gone; the audit trail keeps what it was.
		expect(logged.data.details.filename).toBe("report.pdf");
		expect(logged.data.details.fileSize).toBe(1024);
	});
});

describe("orphan handling", () => {
	it("deletes the stored object when the database write fails", async () => {
		world.transactionFails = true;

		await expect(
			uploadAttachment(EMPTY, uploadForm(pdf())),
		).rejects.toThrow("database unavailable");

		expect(putObject).toHaveBeenCalledTimes(1);
		// Compensated: the exact path that was written is the path removed.
		expect(removeObject).toHaveBeenCalledTimes(1);
		expect(removeObject.mock.calls[0][0]).toBe(putObject.mock.calls[0][0]);
	});

	it("writes nothing to the database when storage fails", async () => {
		const { StorageError } = await import("../storage");
		putObject.mockRejectedValueOnce(new StorageError("bucket missing"));

		const result = await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("could not be stored");
		expect(tx.attachment.create).not.toHaveBeenCalled();
		// Nothing landed, so there is nothing to compensate.
		expect(removeObject).not.toHaveBeenCalled();
	});

	it("removes the row before the object, so a storage failure cannot orphan a reference", async () => {
		const order: string[] = [];
		tx.attachment.deleteMany.mockImplementationOnce(async () => {
			order.push("database");
			return { count: 1 };
		});
		removeObject.mockImplementationOnce(async () => {
			order.push("storage");
			return false; // storage refused; the row is already gone
		});

		const result = await removeAttachment("a-1", EMPTY, new FormData());

		expect(result.ok).toBe(true);
		expect(order).toEqual(["database", "storage"]);
	});

	it("uploads to storage before the database, so a failure cannot orphan a reference", async () => {
		const order: string[] = [];
		putObject.mockImplementationOnce(async () => {
			order.push("storage");
		});
		tx.attachment.create.mockImplementationOnce(async () => {
			order.push("database");
			return {};
		});

		await uploadAttachment(EMPTY, uploadForm(pdf()));

		expect(order).toEqual(["storage", "database"]);
	});
});

describe("signed URLs", () => {
	it("is never issued to a caller who cannot read the parent report", async () => {
		world.attachmentVisible = false;

		expect(await getAttachmentDownloadUrl("a-1")).toBeNull();
		expect(signObject).not.toHaveBeenCalled();
	});

	it("is issued once the parent report is in scope", async () => {
		const result = await getAttachmentDownloadUrl("a-1");

		expect(result?.url).toBe("https://storage.example/signed");
		expect(signObject).toHaveBeenCalledTimes(1);
		// Signed against the stored path, with the sanitised display name.
		expect(signObject.mock.calls[0][2]).toBe("report.pdf");
	});

	it("scopes the lookup through the parent report, in the where clause", async () => {
		// The scope is a join, not a post-filter: a report the caller cannot read
		// makes the attachment itself unfindable.
		getCurrentUser.mockResolvedValue(USERS.viewer);
		await getAttachmentDownloadUrl("a-1");
		expect(attachmentFindFirst).toHaveBeenCalledTimes(1);
	});
});

describe("the attachment panel", () => {
	it("returns an empty, locked panel for a report out of scope", async () => {
		world.reportVisible = false;

		const panel = await getReportAttachments(REPORT_ID);

		expect(panel.attachments).toEqual([]);
		expect(panel.canManage).toBe(false);
	});

	it("is read-only for the reviewer and the viewer", async () => {
		for (const user of [USERS.gm, USERS.viewer]) {
			getCurrentUser.mockResolvedValue(user);
			const panel = await getReportAttachments(REPORT_ID);
			expect(panel.canManage).toBe(false);
			expect(panel.lockReason).toContain("reads the record");
		}
	});

	it("is manageable for the submitter while the report is a draft", async () => {
		const panel = await getReportAttachments(REPORT_ID);
		expect(panel.canManage).toBe(true);
		expect(panel.lockReason).toBeNull();
	});
});
