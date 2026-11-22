/**
 * Integration test — permanent deletion of an archived project (2026-11-22).
 * Runs against a real PostgreSQL database (`npm run test:integration`).
 *
 * 🔴 Refuses to run unless TWD_TEST_DATABASE_URL names a disposable database on
 * this machine, exactly like registry.integration.test.ts.
 *
 * What it proves, against the real triggers of migration
 * 20261122090000_purge_archived_projects:
 * - Admin and GM delete an ARCHIVED project with everything under it — a file
 *   version, a historical (LEGACY_SLW, APPROVED) report with its review action,
 *   attachment and evidence link — and the files folder on disk;
 * - one PROJECT_PURGED audit row survives with the name and counts;
 * - an active project, FINANCE and SLW are refused, and nothing changes;
 * - outside the purge the immutability guards still refuse every such delete.
 */

import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testDatabase = process.env.TWD_TEST_DATABASE_URL ?? "";
if (!/^postgres(ql)?:\/\/[^@/]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(testDatabase)) {
	throw new Error(
		"Set TWD_TEST_DATABASE_URL to a disposable, fully migrated PostgreSQL database on 127.0.0.1 or localhost. This suite never runs against the live database.",
	);
}
process.env.DATABASE_URL = testDatabase;

type SessionUser = { id: string; orgId: string; role: string };
let currentUser: SessionUser;

vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => "127.0.0.1" }) }));

const storageRoot = await mkdtemp(path.join(tmpdir(), "twd-purge-"));
process.env.DOCUMENT_STORAGE_ROOT = storageRoot;
delete process.env.LOCAL_UPLOAD_DIR;

const { prisma } = await import("@/lib/prisma");
const { deleteArchivedProject } = await import("../actions");

const NAME_PREFIX = `__itest_purge__${Date.now()}`;
const users: Record<"admin" | "gm" | "finance" | "slw", SessionUser> = {} as never;
const EMPTY = { ok: false } as const;

async function cleanUp() {
	const ids = (await prisma.project.findMany({ where: { name: { startsWith: NAME_PREFIX } }, select: { id: true } })).map((p) => p.id);
	for (const id of ids) {
		// The purge itself is the only way past the guards, so tidy up through it.
		await prisma.project.update({ where: { id }, data: { status: "ARCHIVED" } });
		currentUser = users.admin;
		await deleteArchivedProject(id, EMPTY, new FormData());
	}
	await prisma.activityLog.deleteMany({ where: { details: { path: ["name"], string_starts_with: NAME_PREFIX } } });
}

/** An archived project holding one stored file and one approved historical report linked to it. */
async function seedProject(label: string, status: "ARCHIVED" | "ONGOING" = "ARCHIVED") {
	const project = await prisma.project.create({
		data: { name: `${NAME_PREFIX} ${label}`, status, createdById: users.admin.id },
		select: { id: true },
	});
	const report = await prisma.progressReport.create({
		data: {
			projectId: project.id,
			period: "2026-08",
			actualPercentage: "40.00",
			workAccomplished: "Pipe laying",
			status: "APPROVED",
			origin: "LEGACY_SLW",
			submittedById: users.slw.id,
			submittedAt: new Date(),
		},
		select: { id: true },
	});
	await prisma.reviewAction.create({ data: { reportId: report.id, action: "APPROVE", actedById: users.gm.id } });
	const attachment = await prisma.attachment.create({
		data: { reportId: report.id, filename: "photo.jpg", storagePath: "legacy/photo.jpg", fileSize: 4, mimeType: "image/jpeg", uploadedById: users.slw.id },
		select: { id: true },
	});
	const document = await prisma.document.create({ data: { projectId: project.id, title: "Contract.pdf" }, select: { id: true } });
	const versionId = randomUUID();
	const storageKey = `Projects/${project.id}/Documents/${document.id}/${versionId}.pdf`;
	await prisma.documentVersion.create({
		data: {
			id: versionId,
			documentId: document.id,
			versionNo: 1,
			filename: "Contract.pdf",
			storageKey,
			mimeType: "application/pdf",
			fileSize: 9,
			sha256: "a".repeat(64),
			state: "READY",
			uploadedById: users.admin.id,
			operationId: randomUUID(),
			sourceAttachmentId: attachment.id,
		},
	});
	await prisma.reportDocument.create({ data: { reportId: report.id, versionId } });
	const file = path.join(storageRoot, storageKey);
	await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
	await writeFile(file, "%PDF-1.4\n");
	return { projectId: project.id, reportId: report.id, documentId: document.id, versionId, folder: path.join(storageRoot, "Projects", project.id) };
}

beforeAll(async () => {
	const rows = await prisma.user.findMany({
		where: { email: { in: ["admin@twd.test", "gm@twd.test", "finance@twd.test", "submitter@slw.test"] } },
		select: { id: true, orgId: true, role: true, email: true },
	});
	const pick = (email: string) => {
		const row = rows.find((r) => r.email === email);
		if (!row) throw new Error(`Seeded user ${email} is missing.`);
		return { id: row.id, orgId: row.orgId, role: row.role };
	};
	users.admin = pick("admin@twd.test");
	users.gm = pick("gm@twd.test");
	users.finance = pick("finance@twd.test");
	users.slw = pick("submitter@slw.test");
	await cleanUp();
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
	await rm(storageRoot, { recursive: true, force: true });
});

describe("deleteArchivedProject", () => {
	it("lets the GM delete an archived project with every record and file under it", async () => {
		const seeded = await seedProject("full");
		currentUser = users.gm;

		const result = await deleteArchivedProject(seeded.projectId, EMPTY, new FormData());
		expect(result).toEqual({ ok: true });

		expect(await prisma.project.count({ where: { id: seeded.projectId } })).toBe(0);
		expect(await prisma.document.count({ where: { id: seeded.documentId } })).toBe(0);
		expect(await prisma.documentVersion.count({ where: { id: seeded.versionId } })).toBe(0);
		expect(await prisma.progressReport.count({ where: { id: seeded.reportId } })).toBe(0);
		expect(await prisma.reviewAction.count({ where: { reportId: seeded.reportId } })).toBe(0);
		expect(await prisma.attachment.count({ where: { reportId: seeded.reportId } })).toBe(0);
		expect(await prisma.reportDocument.count({ where: { reportId: seeded.reportId } })).toBe(0);
		await expect(stat(seeded.folder)).rejects.toMatchObject({ code: "ENOENT" });

		const audit = await prisma.activityLog.findMany({ where: { entityId: seeded.projectId, action: "PROJECT_PURGED" } });
		expect(audit).toHaveLength(1);
		expect(audit[0].userId).toBe(users.gm.id);
		expect(audit[0].details).toMatchObject({
			name: `${NAME_PREFIX} full`,
			removed: { documents: 1, versions: 1, reports: 1 },
			files: ["Contract.pdf"],
		});
	});

	it("lets the Admin delete an archived project that never had a file", async () => {
		const project = await prisma.project.create({ data: { name: `${NAME_PREFIX} empty`, status: "ARCHIVED", createdById: users.admin.id } });
		currentUser = users.admin;
		expect(await deleteArchivedProject(project.id, EMPTY, new FormData())).toEqual({ ok: true });
		expect(await prisma.project.count({ where: { id: project.id } })).toBe(0);
	});

	it("refuses a project that is not archived and changes nothing", async () => {
		const seeded = await seedProject("active", "ONGOING");
		currentUser = users.admin;
		const result = await deleteArchivedProject(seeded.projectId, EMPTY, new FormData());
		expect(result.ok).toBe(false);
		expect(result.formError).toMatch(/archived/i);
		expect(await prisma.documentVersion.count({ where: { id: seeded.versionId } })).toBe(1);
		await expect(stat(seeded.folder)).resolves.toBeTruthy();
	});

	it("refuses FINANCE and SLW even on an archived project", async () => {
		const seeded = await seedProject("forbidden");
		for (const who of [users.finance, users.slw]) {
			currentUser = who;
			await expect(deleteArchivedProject(seeded.projectId, EMPTY, new FormData())).rejects.toThrow("Forbidden");
		}
		expect(await prisma.project.count({ where: { id: seeded.projectId } })).toBe(1);
	});

	it("keeps the database guards on outside the purge", async () => {
		const seeded = await seedProject("guarded");
		// Archived, but no purge setting: the trigger still refuses.
		await expect(prisma.documentVersion.delete({ where: { id: seeded.versionId } })).rejects.toThrow(/must be retained/);
		await expect(prisma.progressReport.delete({ where: { id: seeded.reportId } })).rejects.toThrow(/immutable/);
		// The setting names a project that is not archived: still refused.
		const active = await seedProject("guarded-active", "ONGOING");
		await expect(
			prisma.$transaction(async (tx) => {
				await tx.$queryRaw`SELECT set_config('twd.purge_project', ${active.projectId}, true)`;
				await tx.documentVersion.delete({ where: { id: active.versionId } });
			}),
		).rejects.toThrow(/must be retained/);
	});
});
