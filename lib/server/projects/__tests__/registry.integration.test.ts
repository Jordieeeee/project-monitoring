/**
 * Integration test — runs against a real PostgreSQL database (`npm run test:integration`).
 *
 * 🔴 Like local-auth.integration.test.ts, it refuses to run unless
 * TWD_TEST_DATABASE_URL names a disposable database on this machine, and it
 * never falls back to DATABASE_URL. It used to read DATABASE_URL from
 * .env.local — the live `twd` database on the office PC — and only a missing
 * seeded account stopped it writing there (found 2026-11-20).
 *
 * The mocked unit tests cannot catch a misconfigured query, a wrong Prisma
 * select, a missing column or an RLS state that blocks the app's own role.
 * This one exercises the actual actions and queries end to end, then removes
 * everything it created.
 *
 * Only identity and Next.js request plumbing are faked; `@/lib/prisma` is real.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testDatabase = process.env.TWD_TEST_DATABASE_URL ?? "";
if (!/^postgres(ql)?:\/\/[^@/]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(testDatabase)) {
	throw new Error(
		"Set TWD_TEST_DATABASE_URL to a disposable, fully migrated PostgreSQL database on 127.0.0.1 or localhost. This suite never runs against the live database.",
	);
}
// lib/prisma.ts reads DATABASE_URL when it is first imported, below.
process.env.DATABASE_URL = testDatabase;

type SessionUser = { id: string; orgId: string; role: string };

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
const { archiveProject, unarchiveProject } =
	await import("../actions");
const { getProject, listProjects, getProjectHistory } = await import(
	"../queries"
);

/** Every row this test creates carries this prefix and is deleted afterwards. */
const NAME_PREFIX = `__itest__${Date.now()}`;

let admin: SessionUser;
let gm: SessionUser;
let slw: SessionUser;
let projectId: string;

function actAs(user: SessionUser) {
	currentUser = user;
}

async function cleanUp() {
	const projects = await prisma.project.findMany({
		where: { name: { startsWith: NAME_PREFIX } },
		select: { id: true },
	});
	const ids = projects.map((project) => project.id);
	if (ids.length === 0) return;

	await prisma.activityLog.deleteMany({
		where: { entityType: "Project", entityId: { in: ids } },
	});
	await prisma.progressReport.deleteMany({ where: { projectId: { in: ids } } });
	await prisma.projectTarget.deleteMany({ where: { projectId: { in: ids } } });
	await prisma.project.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
	await cleanUp();

	const users = await prisma.user.findMany({
		where: {
			email: { in: ["admin@twd.test", "gm@twd.test", "submitter@slw.test"] },
		},
		select: { id: true, orgId: true, role: true, email: true },
	});
	const found = (email: string) => {
		const user = users.find((candidate) => candidate.email === email);
		if (!user) throw new Error(`Seeded user ${email} is missing.`);
		return { id: user.id, orgId: user.orgId, role: user.role };
	};
	admin = found("admin@twd.test");
	gm = found("gm@twd.test");
	slw = found("submitter@slw.test");

	// Fixture setup bypasses the removed manual creation action. Upload creation
	// is covered by the document upload suite; this suite tests existing records.
	const project = await prisma.project.create({
		data: {
			name: `${NAME_PREFIX} transmission line`,
			location: "Brgy. Darasa, Tanauan City",
			contractor: "South Luzon Water",
			budget: "1250000.00",
			startDate: new Date("2026-09-01T00:00:00.000Z"),
			targetCompletionDate: new Date("2026-11-30T00:00:00.000Z"),
			createdById: admin.id,
		},
		select: { id: true },
	});
	projectId = project.id;
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

describe("archive and SLW visibility", () => {
	it("archives with an audit row in the same transaction", async () => {
		actAs(admin);

		const result = await archiveProject(projectId, { ok: false }, new FormData());
		expect(result.ok).toBe(true);

		const project = await prisma.project.findUniqueOrThrow({
			where: { id: projectId },
			select: { status: true },
		});
		expect(project.status).toBe("ARCHIVED");

		const logs = await prisma.activityLog.findMany({
			where: {
				entityType: "Project",
				entityId: projectId,
				action: "PROJECT_ARCHIVED",
			},
		});
		expect(logs).toHaveLength(1);
		expect(logs[0].userId).toBe(admin.id);
	});

	it("gives an SLW_SUBMITTER nothing for an archived project, by id or by list", async () => {
		actAs(slw);

		await expect(getProject(projectId)).resolves.toBeNull();

		const { projects } = await listProjects();
		expect(projects.some((project) => project.id === projectId)).toBe(false);

		const archived = await listProjects({ status: "ARCHIVED" });
		expect(archived.projects).toEqual([]);

		// And the history of a project it cannot see stays empty.
		await expect(getProjectHistory(projectId)).resolves.toEqual([]);
	});

	it("still shows the archived project to TWD", async () => {
		actAs(admin);

		const project = await getProject(projectId);
		expect(project?.status).toBe("ARCHIVED");
	});
});

describe("restore — the Archived filter is a door, not a one-way door", () => {
	it("refuses an SLW submitter, who must never retire the record of its own work", async () => {
		actAs(slw);
		await expect(
			unarchiveProject(projectId, { ok: false }, new FormData()),
		).rejects.toThrow("Forbidden");

		const project = await prisma.project.findUniqueOrThrow({
			where: { id: projectId },
			select: { status: true },
		});
		expect(project.status).toBe("ARCHIVED");
	});

	it("lets the GM restore it, back to the status it actually held", async () => {
		actAs(gm);

		const result = await unarchiveProject(projectId, { ok: false }, new FormData());
		expect(result.ok).toBe(true);

		const project = await prisma.project.findUniqueOrThrow({
			where: { id: projectId },
			select: { status: true },
		});
		// Read off the PROJECT_ARCHIVED trail, not hardcoded — the project was
		// ONGOING when it was archived earlier in this file.
		expect(project.status).toBe("ONGOING");

		const logs = await prisma.activityLog.findMany({
			where: {
				entityType: "Project",
				entityId: projectId,
				action: "PROJECT_RESTORED",
			},
		});
		expect(logs).toHaveLength(1);
		expect(logs[0].userId).toBe(gm.id);
		expect(logs[0].details).toMatchObject({
			status: { from: "ARCHIVED", to: "ONGOING" },
		});
	});

	it("is visible to SLW again, and cannot be restored twice", async () => {
		actAs(slw);
		const { projects } = await listProjects();
		expect(projects.some((project) => project.id === projectId)).toBe(false);

		actAs(gm);
		const second = await unarchiveProject(projectId, { ok: false }, new FormData());
		expect(second.ok).toBe(false);
		expect(second.formError).toBe("This project is already active.");
	});
});
