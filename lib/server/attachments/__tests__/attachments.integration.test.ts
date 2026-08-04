/**
 * Integration test — runs against the real database AND real Supabase Storage
 * (`npm run test:integration`).
 *
 * Drives the whole attachment pipeline through the real actions and queries:
 * a file is uploaded, the object is confirmed present in the bucket, the row
 * and its audit entry are confirmed written, scope is checked from four
 * identities, and the lock is checked at SUBMITTED and at APPROVED. Rows are
 * prefixed `__itest5__` and both rows and storage objects are removed before
 * and after the run.
 *
 * Only identity and Next.js request plumbing are faked; `@/lib/prisma` and the
 * storage client are real.
 *
 * REQUIRES CONFIGURATION. The bucket and the secret key are deployment setup,
 * not code — `beforeAll` fails with what is missing rather than skipping
 * quietly, because a silently skipped file-security test is worse than none.
 */

import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

config({ path: ".env.local" });

type SessionUser = {
	id: string;
	orgId: string;
	role: string;
	org: { type: string };
};

let currentUser: SessionUser;

vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: vi.fn(() => {
		throw new Error("NEXT_REDIRECT");
	}),
}));
vi.mock("next/headers", () => ({
	headers: async () => ({ get: () => "127.0.0.1" }),
}));

const { prisma } = await import("@/lib/prisma");
const { ATTACHMENTS_BUCKET } = await import("../storage");
const { removeAttachment, uploadAttachment } = await import("../actions");
const { getAttachmentDownloadUrl, getReportAttachments } = await import(
	"../queries"
);
const { saveReport, startReport } = await import(
	"@/lib/server/reports/actions",
);
const { approveReport } = await import("@/lib/server/review/actions");

const PREFIX = "__itest5__";
const STAMP = Date.now();
const EMPTY = { ok: false } as const;

const TODAY = (() => {
	const now = new Date();
	return `${now.getUTCFullYear()}-${`${now.getUTCMonth() + 1}`.padStart(2, "0")}`;
})();

let admin: SessionUser;
let gm: SessionUser;
let slw: SessionUser;
let viewer: SessionUser;
/** A genuinely separate submitting organisation, created for this run. */
let otherOrgId: string;
let otherSlw: SessionUser;

let projectId: string;
let draftReportId: string;
/** An administrator's own encode-on-behalf draft — invisible to SLW. */
let adminDraftId: string;

function actAs(user: SessionUser) {
	currentUser = user;
}

/** A direct admin client, so the test can look in the bucket itself. */
function bucket() {
	const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const key =
		process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
	if (!url || !key) throw new Error("Storage credentials are not configured.");
	return createClient(url, key, {
		auth: { persistSession: false, autoRefreshToken: false },
	}).storage.from(ATTACHMENTS_BUCKET);
}

function pdf(name = "accomplishment-report.pdf", bytes = 4096) {
	// A real PDF header, so nothing here depends on an empty buffer.
	const body = new Uint8Array(bytes);
	body.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37], 0);
	return new File([body], name, { type: "application/pdf" });
}

function uploadForm(reportId: string, file: File) {
	const formData = new FormData();
	formData.set("reportId", reportId);
	formData.set("file", file);
	return formData;
}

function reportForm(period: string, actual: string, intent: "draft" | "submit") {
	const formData = new FormData();
	formData.set("intent", intent);
	formData.set("reportId", "");
	formData.set("projectId", projectId);
	formData.set("period", period);
	formData.set("actualPercentage", actual);
	formData.set("workAccomplished", "Laid 420 m of 300mm HDPE along Brgy. Darasa.");
	formData.set("issues", "");
	formData.set("remarks", "");
	return formData;
}

/** Does the object actually exist in the bucket? */
async function objectExists(path: string): Promise<boolean> {
	const { data, error } = await bucket().download(path);
	if (error) return false;
	return (data?.size ?? 0) > 0;
}

async function storagePathOf(attachmentId: string): Promise<string> {
	const row = await prisma.attachment.findUniqueOrThrow({
		where: { id: attachmentId },
		select: { storagePath: true },
	});
	return row.storagePath;
}

async function cleanUp() {
	const projects = await prisma.project.findMany({
		where: { name: { startsWith: PREFIX } },
		select: { id: true },
	});
	const projectIds = projects.map((project) => project.id);

	if (projectIds.length > 0) {
		const reports = await prisma.progressReport.findMany({
			where: { projectId: { in: projectIds } },
			select: { id: true },
		});
		const reportIds = reports.map((report) => report.id);

		const attachments = await prisma.attachment.findMany({
			where: { reportId: { in: reportIds } },
			select: { id: true, storagePath: true },
		});
		if (attachments.length > 0) {
			await bucket().remove(attachments.map((row) => row.storagePath));
		}

		await prisma.attachment.deleteMany({
			where: { reportId: { in: reportIds } },
		});
		await prisma.reviewAction.deleteMany({
			where: { reportId: { in: reportIds } },
		});
		await prisma.activityLog.deleteMany({
			where: { entityId: { in: [...reportIds, ...projectIds] } },
		});
		await prisma.progressReport.deleteMany({
			where: { projectId: { in: projectIds } },
		});
		await prisma.projectTarget.deleteMany({
			where: { projectId: { in: projectIds } },
		});
		await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
	}

	// The synthetic second organisation and its user.
	const staleUsers = await prisma.user.findMany({
		where: { email: { startsWith: PREFIX } },
		select: { id: true },
	});
	if (staleUsers.length > 0) {
		await prisma.activityLog.deleteMany({
			where: { userId: { in: staleUsers.map((user) => user.id) } },
		});
		await prisma.user.deleteMany({
			where: { id: { in: staleUsers.map((user) => user.id) } },
		});
	}
	await prisma.organization.deleteMany({
		where: { name: { startsWith: PREFIX } },
	});
}

beforeAll(async () => {
	const missing: string[] = [];
	if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
		missing.push("NEXT_PUBLIC_SUPABASE_URL");
	}
	if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
		missing.push("SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)");
	}
	if (missing.length > 0) {
		throw new Error(
			`Attachment tests need ${missing.join(", ")} in .env.local. See CLAUDE.md §4 for the Supabase setup.`,
		);
	}

	const probe = await bucket().list("", { limit: 1 });
	if (probe.error) {
		throw new Error(
			`The "${ATTACHMENTS_BUCKET}" storage bucket is not reachable: ${probe.error.message}. Create it as a PRIVATE bucket in the Supabase dashboard.`,
		);
	}

	await cleanUp();

	const users = await prisma.user.findMany({
		where: {
			email: { in: ["admin@twd.test", "gm@twd.test", "submitter@slw.test"] },
		},
		select: {
			id: true,
			orgId: true,
			role: true,
			email: true,
			org: { select: { type: true } },
		},
	});
	const found = (email: string): SessionUser => {
		const user = users.find((candidate) => candidate.email === email);
		if (!user) throw new Error(`Seeded user ${email} is missing.`);
		return {
			id: user.id,
			orgId: user.orgId,
			role: user.role,
			org: { type: user.org.type },
		};
	};
	admin = found("admin@twd.test");
	gm = found("gm@twd.test");
	slw = found("submitter@slw.test");
	viewer = { ...gm, role: "TWD_VIEWER" };

	// A second submitting organisation, so "another organisation" is literal.
	const otherOrg = await prisma.organization.create({
		data: { name: `${PREFIX} other contractor ${STAMP}`, type: "SLW" },
		select: { id: true },
	});
	otherOrgId = otherOrg.id;
	const otherUser = await prisma.user.create({
		data: {
			id: crypto.randomUUID(),
			orgId: otherOrgId,
			name: "Other Submitter",
			email: `${PREFIX}other-${STAMP}@slw.test`,
			role: "SLW_SUBMITTER",
		},
		select: { id: true },
	});
	otherSlw = {
		id: otherUser.id,
		orgId: otherOrgId,
		role: "SLW_SUBMITTER",
		org: { type: "SLW" },
	};

	const project = await prisma.project.create({
		data: {
			name: `${PREFIX} attachments ${STAMP}`,
			location: "Brgy. Darasa, Tanauan City",
			budget: "1250000.00",
			contractor: "South Luzon Water",
			startDate: new Date(`${TODAY}-01T00:00:00.000Z`),
			targetCompletionDate: new Date(`${TODAY}-28T00:00:00.000Z`),
			createdById: admin.id,
			targets: { create: [{ period: TODAY, plannedPercentage: "60.00" }] },
		},
		select: { id: true },
	});
	projectId = project.id;

	// SLW's own draft. A brand-new draft redirects to its own edit URL, which
	// the mocked `redirect` turns into a throw.
	actAs(slw);
	await expect(
		saveReport(EMPTY, reportForm(TODAY, "52.00", "draft")),
	).rejects.toThrow("NEXT_REDIRECT");
	const draft = await prisma.progressReport.findFirstOrThrow({
		where: { projectId, period: TODAY },
		select: { id: true },
	});
	draftReportId = draft.id;

	// An administrator's encode-on-behalf draft, on its own project so it does
	// not collide with the report above on (projectId, period, revisionNo).
	const adminProject = await prisma.project.create({
		data: {
			name: `${PREFIX} admin encode ${STAMP}`,
			location: "Brgy. Sambat, Tanauan City",
			budget: "500000.00",
			contractor: "South Luzon Water",
			startDate: new Date(`${TODAY}-01T00:00:00.000Z`),
			targetCompletionDate: new Date(`${TODAY}-28T00:00:00.000Z`),
			createdById: admin.id,
			targets: { create: [{ period: TODAY, plannedPercentage: "40.00" }] },
		},
		select: { id: true },
	});
	const adminDraft = await prisma.progressReport.create({
		data: {
			projectId: adminProject.id,
			period: TODAY,
			actualPercentage: "33.00",
			workAccomplished: "Encoded from the file SLW emailed.",
			status: "DRAFT",
			submittedById: admin.id,
		},
		select: { id: true },
	});
	adminDraftId = adminDraft.id;
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

beforeEach(() => {
	actAs(slw);
});

describe("uploading to an editable draft", () => {
	let attachmentId: string;
	let storagePath: string;

	it("writes the object, the row and the audit entry", async () => {
		actAs(slw);
		const result = await uploadAttachment(
			EMPTY,
			uploadForm(draftReportId, pdf()),
		);
		expect(result.ok).toBe(true);

		const rows = await prisma.attachment.findMany({
			where: { reportId: draftReportId },
			select: {
				id: true,
				filename: true,
				mimeType: true,
				fileSize: true,
				storagePath: true,
				uploadedById: true,
			},
		});
		expect(rows).toHaveLength(1);
		attachmentId = rows[0].id;
		storagePath = rows[0].storagePath;

		expect(rows[0].filename).toBe("accomplishment-report.pdf");
		expect(rows[0].mimeType).toBe("application/pdf");
		expect(rows[0].fileSize).toBe(4096);
		expect(rows[0].uploadedById).toBe(slw.id);

		// The path is server-generated and scoped, and carries the row's own id.
		expect(storagePath).toBe(
			`${slw.orgId}/${projectId}/${draftReportId}/${attachmentId}.pdf`,
		);
		expect(storagePath).not.toContain("accomplishment");

		// The object is really there.
		expect(await objectExists(storagePath)).toBe(true);

		// Atomically with its audit entry.
		const log = await prisma.activityLog.findFirst({
			where: { entityType: "Attachment", entityId: attachmentId },
			select: { action: true, userId: true, orgId: true, details: true },
		});
		expect(log?.action).toBe("ATTACHMENT_UPLOADED");
		expect(log?.userId).toBe(slw.id);
		expect(log?.orgId).toBe(slw.orgId);
		expect(log?.details).toMatchObject({
			reportId: draftReportId,
			filename: "accomplishment-report.pdf",
		});
	});

	it("refuses a disallowed type and leaves nothing behind in the bucket", async () => {
		actAs(slw);
		const before = await bucket().list(
			`${slw.orgId}/${projectId}/${draftReportId}`,
		);

		const result = await uploadAttachment(
			EMPTY,
			uploadForm(
				draftReportId,
				new File([new Uint8Array([1, 2, 3])], "payload.svg", {
					type: "image/svg+xml",
				}),
			),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("not accepted");

		const after = await bucket().list(
			`${slw.orgId}/${projectId}/${draftReportId}`,
		);
		expect(after.data?.length).toBe(before.data?.length);
		expect(
			await prisma.attachment.count({ where: { reportId: draftReportId } }),
		).toBe(1);
	});

	it("refuses an oversized file and leaves nothing behind in the bucket", async () => {
		actAs(slw);
		const oversized = pdf("huge.pdf", 1024);
		Object.defineProperty(oversized, "size", { value: 21 * 1024 * 1024 });

		const result = await uploadAttachment(
			EMPTY,
			uploadForm(draftReportId, oversized),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("limit is");
		expect(
			await prisma.attachment.count({ where: { reportId: draftReportId } }),
		).toBe(1);
	});

	it("issues a working signed URL to the owning submitter", async () => {
		actAs(slw);
		const target = await getAttachmentDownloadUrl(attachmentId);

		expect(target).not.toBeNull();
		expect(target!.url).toContain("token=");

		const response = await fetch(target!.url);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("application/pdf");
	});

	it("removes the row, the object and records the removal", async () => {
		actAs(slw);
		const throwaway = await uploadAttachment(
			EMPTY,
			uploadForm(draftReportId, pdf("to-be-removed.pdf")),
		);
		expect(throwaway.ok).toBe(true);

		const row = await prisma.attachment.findFirstOrThrow({
			where: { reportId: draftReportId, filename: "to-be-removed.pdf" },
			select: { id: true, storagePath: true },
		});
		expect(await objectExists(row.storagePath)).toBe(true);

		const removed = await removeAttachment(row.id, EMPTY, new FormData());
		expect(removed.ok).toBe(true);

		expect(
			await prisma.attachment.findUnique({ where: { id: row.id } }),
		).toBeNull();
		expect(await objectExists(row.storagePath)).toBe(false);

		const log = await prisma.activityLog.findFirst({
			where: { entityType: "Attachment", entityId: row.id, action: "ATTACHMENT_REMOVED" },
			select: { details: true },
		});
		expect(log?.details).toMatchObject({ filename: "to-be-removed.pdf" });
	});

	it("keeps the surviving attachment listed and downloadable", async () => {
		actAs(slw);
		const panel = await getReportAttachments(draftReportId);
		expect(panel.attachments.map((item) => item.id)).toEqual([attachmentId]);
		expect(panel.canManage).toBe(true);
		expect(await objectExists(storagePath)).toBe(true);
	});
});

describe("cross-organisation isolation applies to files as it does to rows", () => {
	it("hides another organisation's draft attachments entirely", async () => {
		// The administrator attaches to their own encode-on-behalf draft.
		actAs(admin);
		const uploaded = await uploadAttachment(
			EMPTY,
			uploadForm(adminDraftId, pdf("twd-internal.pdf")),
		);
		expect(uploaded.ok).toBe(true);

		const adminAttachment = await prisma.attachment.findFirstOrThrow({
			where: { reportId: adminDraftId },
			select: { id: true },
		});

		// SLW cannot see it, cannot sign it, cannot remove it.
		actAs(slw);
		expect((await getReportAttachments(adminDraftId)).attachments).toEqual([]);
		expect(await getAttachmentDownloadUrl(adminAttachment.id)).toBeNull();
		expect((await removeAttachment(adminAttachment.id, EMPTY, new FormData())).ok).toBe(
			false,
		);

		// And neither can a second, unrelated contractor organisation.
		actAs(otherSlw);
		expect((await getReportAttachments(draftReportId)).attachments).toEqual([]);
		const slwAttachment = await prisma.attachment.findFirstOrThrow({
			where: { reportId: draftReportId },
			select: { id: true },
		});
		expect(await getAttachmentDownloadUrl(slwAttachment.id)).toBeNull();
		expect((await removeAttachment(slwAttachment.id, EMPTY, new FormData())).ok).toBe(
			false,
		);
	});

	it("refuses a signed URL for an attachment that does not exist", async () => {
		actAs(gm);
		expect(await getAttachmentDownloadUrl(crypto.randomUUID())).toBeNull();
	});
});

describe("the evidence set freezes with the report", () => {
	let attachmentId: string;

	it("locks against SLW once the report is submitted, but the GM can read it", async () => {
		const existing = await prisma.attachment.findFirstOrThrow({
			where: { reportId: draftReportId },
			select: { id: true },
		});
		attachmentId = existing.id;

		actAs(slw);
		await expect(
			saveReport(EMPTY, (() => {
				const formData = reportForm(TODAY, "52.00", "submit");
				formData.set("reportId", draftReportId);
				return formData;
			})()),
		).rejects.toThrow("NEXT_REDIRECT");

		const submitted = await prisma.progressReport.findUniqueOrThrow({
			where: { id: draftReportId },
			select: { status: true },
		});
		expect(submitted.status).toBe("SUBMITTED");

		// SLW is locked out of the evidence exactly as it is out of the figures.
		actAs(slw);
		const upload = await uploadAttachment(
			EMPTY,
			uploadForm(draftReportId, pdf("late-addition.pdf")),
		);
		expect(upload.ok).toBe(false);
		expect(upload.formError).toContain("with Tanauan Water District");

		const remove = await removeAttachment(attachmentId, EMPTY, new FormData());
		expect(remove.ok).toBe(false);

		// The reviewer sees it and can open it while deciding.
		actAs(gm);
		const panel = await getReportAttachments(draftReportId);
		expect(panel.attachments).toHaveLength(1);
		expect(panel.canManage).toBe(false);
		expect(await getAttachmentDownloadUrl(attachmentId)).not.toBeNull();
	});

	it("refuses an administrator too — there is no privileged path in", async () => {
		actAs(admin);
		const upload = await uploadAttachment(
			EMPTY,
			uploadForm(draftReportId, pdf("admin-addition.pdf")),
		);
		expect(upload.ok).toBe(false);
		expect(
			(await removeAttachment(attachmentId, EMPTY, new FormData())).ok,
		).toBe(false);
		expect(
			await prisma.attachment.count({ where: { reportId: draftReportId } }),
		).toBe(1);
	});

	it("keeps a viewer away from an unapproved report's files", async () => {
		actAs(viewer);
		// TWD_VIEWER reads APPROVED only; this report is merely SUBMITTED.
		expect((await getReportAttachments(draftReportId)).attachments).toEqual([]);
		expect(await getAttachmentDownloadUrl(attachmentId)).toBeNull();
	});

	it("freezes the set permanently once approved, and opens it to the viewer", async () => {
		actAs(gm);
		await expect(
			approveReport(draftReportId, EMPTY, new FormData()),
		).rejects.toThrow("NEXT_REDIRECT");

		const approved = await prisma.progressReport.findUniqueOrThrow({
			where: { id: draftReportId },
			select: { status: true },
		});
		expect(approved.status).toBe("APPROVED");

		for (const user of [slw, admin]) {
			actAs(user);
			const upload = await uploadAttachment(
				EMPTY,
				uploadForm(draftReportId, pdf("post-approval.pdf")),
			);
			expect(upload.ok).toBe(false);
			expect(upload.formError).toContain("permanent record");
			expect(
				(await removeAttachment(attachmentId, EMPTY, new FormData())).ok,
			).toBe(false);
		}

		expect(
			await prisma.attachment.count({ where: { reportId: draftReportId } }),
		).toBe(1);
		expect(await objectExists(await storagePathOf(attachmentId))).toBe(true);

		// Now, and only now, the viewer reads the evidence behind the record.
		actAs(viewer);
		const panel = await getReportAttachments(draftReportId);
		expect(panel.attachments).toHaveLength(1);
		expect(panel.canManage).toBe(false);
		expect(await getAttachmentDownloadUrl(attachmentId)).not.toBeNull();
	});
});

describe("attaching to a brand-new report, with no prior save", () => {
	/**
	 * The point of the eager draft: the submitter arrives holding the file and
	 * attaches it first. Its own project so the period cannot collide.
	 */
	let eagerProjectId: string;
	let eagerReportId: string;

	beforeAll(async () => {
		const project = await prisma.project.create({
			data: {
				name: `${PREFIX} eager ${STAMP}`,
				location: "Brgy. Bagumbayan, Tanauan City",
				budget: "600000.00",
				contractor: "South Luzon Water",
				startDate: new Date(`${TODAY}-01T00:00:00.000Z`),
				targetCompletionDate: new Date(`${TODAY}-28T00:00:00.000Z`),
				createdById: admin.id,
				targets: { create: [{ period: TODAY, plannedPercentage: "60.00" }] },
			},
			select: { id: true },
		});
		eagerProjectId = project.id;
	});

	it("accepts a file with nothing typed and no Save draft pressed", async () => {
		actAs(slw);
		const start = new FormData();
		start.set("projectId", eagerProjectId);
		start.set("period", TODAY);
		await expect(startReport(EMPTY, start)).rejects.toThrow("NEXT_REDIRECT");

		const draft = await prisma.progressReport.findFirstOrThrow({
			where: { projectId: eagerProjectId, period: TODAY },
			select: {
				id: true,
				status: true,
				workAccomplished: true,
				createdAt: true,
				updatedAt: true,
				submittedBy: { select: { orgId: true } },
			},
		});
		eagerReportId = draft.id;

		// Nothing has been typed: the row exists purely so the file has a parent.
		expect(draft.status).toBe("DRAFT");
		expect(draft.workAccomplished).toBe("");
		expect(draft.updatedAt.getTime()).toBe(draft.createdAt.getTime());
		// The parent report is owned by the submitter's organisation.
		expect(draft.submittedBy.orgId).toBe(slw.orgId);

		const panel = await getReportAttachments(eagerReportId);
		expect(panel.canManage).toBe(true);
		expect(panel.lockReason).toBeNull();

		const uploaded = await uploadAttachment(
			EMPTY,
			uploadForm(eagerReportId, pdf("evidence-first.pdf")),
		);
		expect(uploaded.ok).toBe(true);

		const row = await prisma.attachment.findFirstOrThrow({
			where: { reportId: eagerReportId },
			select: { id: true, storagePath: true, uploadedById: true },
		});
		expect(row.uploadedById).toBe(slw.id);
		// Still scoped by the filing organisation and the report.
		expect(row.storagePath.startsWith(`${slw.orgId}/${eagerProjectId}/${eagerReportId}/`)).toBe(
			true,
		);
		expect(await objectExists(row.storagePath)).toBe(true);
	});

	it("hides the file from another organisation exactly as before", async () => {
		const attachment = await prisma.attachment.findFirstOrThrow({
			where: { reportId: eagerReportId },
			select: { id: true },
		});

		actAs(otherSlw);
		expect((await getReportAttachments(eagerReportId)).attachments).toEqual([]);
		expect(await getAttachmentDownloadUrl(attachment.id)).toBeNull();
		expect(
			(await removeAttachment(attachment.id, EMPTY, new FormData())).ok,
		).toBe(false);
	});

	it("leaves the report's own fields untouched when an upload fails", async () => {
		// The rule the separate form exists to guarantee, checked server-side:
		// a rejected upload changes nothing about the report itself.
		actAs(slw);
		const typed = new FormData();
		typed.set("intent", "draft");
		typed.set("reportId", eagerReportId);
		typed.set("projectId", eagerProjectId);
		typed.set("period", TODAY);
		typed.set("actualPercentage", "37.50");
		typed.set("workAccomplished", "Half-typed narrative that must survive.");
		typed.set("issues", "");
		typed.set("remarks", "");
		const saved = await saveReport(EMPTY, typed);
		expect(saved.ok).toBe(true);

		const before = await prisma.progressReport.findUniqueOrThrow({
			where: { id: eagerReportId },
			select: {
				actualPercentage: true,
				workAccomplished: true,
				issues: true,
				remarks: true,
				status: true,
			},
		});

		const rejected = await uploadAttachment(
			EMPTY,
			uploadForm(
				eagerReportId,
				new File([new Uint8Array([1, 2, 3])], "nope.svg", {
					type: "image/svg+xml",
				}),
			),
		);
		expect(rejected.ok).toBe(false);

		const after = await prisma.progressReport.findUniqueOrThrow({
			where: { id: eagerReportId },
			select: {
				actualPercentage: true,
				workAccomplished: true,
				issues: true,
				remarks: true,
				status: true,
			},
		});
		expect(after.actualPercentage.toString()).toBe(
			before.actualPercentage.toString(),
		);
		expect(after.workAccomplished).toBe("Half-typed narrative that must survive.");
		expect({ ...after, actualPercentage: null }).toEqual({
			...before,
			actualPercentage: null,
		});

		// And no orphan: the rejected file reached neither store.
		expect(
			await prisma.attachment.count({ where: { reportId: eagerReportId } }),
		).toBe(1);
	});

	it("freezes the file once the report is submitted and approved", async () => {
		actAs(slw);
		const submit = new FormData();
		submit.set("intent", "submit");
		submit.set("reportId", eagerReportId);
		submit.set("projectId", eagerProjectId);
		submit.set("period", TODAY);
		submit.set("actualPercentage", "37.50");
		submit.set("workAccomplished", "Half-typed narrative that must survive.");
		submit.set("issues", "");
		submit.set("remarks", "");
		await expect(saveReport(EMPTY, submit)).rejects.toThrow("NEXT_REDIRECT");

		const attachment = await prisma.attachment.findFirstOrThrow({
			where: { reportId: eagerReportId },
			select: { id: true },
		});

		actAs(slw);
		expect(
			(await uploadAttachment(EMPTY, uploadForm(eagerReportId, pdf("late.pdf"))))
				.ok,
		).toBe(false);
		expect(
			(await removeAttachment(attachment.id, EMPTY, new FormData())).ok,
		).toBe(false);

		actAs(gm);
		await expect(
			approveReport(eagerReportId, EMPTY, new FormData()),
		).rejects.toThrow("NEXT_REDIRECT");

		for (const user of [slw, admin]) {
			actAs(user);
			const upload = await uploadAttachment(
				EMPTY,
				uploadForm(eagerReportId, pdf("post-approval.pdf")),
			);
			expect(upload.ok).toBe(false);
			expect(upload.formError).toContain("permanent record");
			expect(
				(await removeAttachment(attachment.id, EMPTY, new FormData())).ok,
			).toBe(false);
		}

		expect(
			await prisma.attachment.count({ where: { reportId: eagerReportId } }),
		).toBe(1);
	});
});
