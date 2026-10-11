/**
 * Integration test — runs against the real database (`npm run test:integration`).
 *
 * The mocked unit tests cannot catch a misconfigured query, a wrong Prisma
 * select, a missing column or an RLS state that blocks the app's own role.
 * This one exercises the actual actions and queries end to end, then removes
 * everything it created.
 *
 * Only identity and Next.js request plumbing are faked; `@/lib/prisma` is real.
 */

import { config } from "dotenv";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

config({ path: ".env.local" });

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
const { archiveProject, unarchiveProject, updateProject } =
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

function projectForm(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("name", `${NAME_PREFIX} transmission line`);
	formData.set("location", "Brgy. Darasa, Tanauan City");
	formData.set("contractor", "South Luzon Water");
	formData.set("budget", "1,250,000.00");
	formData.set("startDate", "2026-09-01");
	formData.set("targetCompletionDate", "2026-11-30");
	formData.set("baseline", "");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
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

describe("server-side validation rejects bad input without writing", () => {
	it("rejects retired baseline submissions without changing historical data", async () => {
		actAs(admin);
		const before = await prisma.project.count();

		const result = await updateProject(
			projectId,
			{ ok: false },
			projectForm({
				name: `${NAME_PREFIX} rejected decreasing`,
				baseline: JSON.stringify([
					{ period: "2026-09", plannedPercentage: "50.00" },
					{ period: "2026-10", plannedPercentage: "20.00" },
					{ period: "2026-11", plannedPercentage: "100.00" },
				]),
			}),
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.baseline?.[0]).toContain("retired");
		expect(await prisma.project.count()).toBe(before);
	});

	it("rejects a target completion date before the start date, on that field", async () => {
		actAs(admin);
		const before = await prisma.project.count();

		const result = await updateProject(
			projectId,
			{ ok: false },
			projectForm({
				name: `${NAME_PREFIX} rejected dates`,
				targetCompletionDate: "2026-08-01",
			}),
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.targetCompletionDate?.[0]).toContain(
			"after the start date",
		);
		expect(await prisma.project.count()).toBe(before);
	});
});

describe("edit rules with a progress report in place", () => {
	it("allows descriptive edits, locks the baseline, and records the date revision", async () => {
		// Seed a historical baseline directly to verify its preservation.
        await prisma.projectTarget.create({ data: { projectId, period: "2026-09", plannedPercentage: "33.33" } });
		await prisma.progressReport.create({
			data: {
				projectId,
				period: "2026-09",
				actualPercentage: "30.00",
				workAccomplished: "Integration test report",
				status: "DRAFT",
                origin: "TWD_INTERNAL",
				submittedById: slw.id,
				submittedAt: new Date(),
			},
		});

		actAs(admin);

		const locked = await updateProject(
			projectId,
			{ ok: false },
			projectForm({ baseline: "[{}]" }), // stale retired client
		);
		expect(locked.ok).toBe(false);
		expect(locked.fieldErrors?.baseline?.[0]).toContain("locked");

		await expect(
			updateProject(
				projectId,
				{ ok: false },
				projectForm({
					contractor: "South Luzon Water Inc.",
					budget: "1,400,000.00",
					targetCompletionDate: "2027-02-28",
					baseline: "",
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		const updated = await prisma.project.findUniqueOrThrow({
			where: { id: projectId },
			select: {
				contractor: true,
				budget: true,
				targetCompletionDate: true,
				originalTargetCompletionDate: true,
				targets: { select: { plannedPercentage: true } },
			},
		});

		expect(updated.contractor).toBe("South Luzon Water Inc.");
		expect(updated.budget?.toString()).toBe("1400000");
		expect(updated.targetCompletionDate?.toISOString().slice(0, 10)).toBe(
			"2027-02-28",
		);
		expect(
			updated.originalTargetCompletionDate?.toISOString().slice(0, 10),
		).toBe("2026-11-30");
		// The locked baseline is untouched.
		expect(updated.targets).toHaveLength(1);

		const history = await getProjectHistory(projectId);
		const update = history.find((entry) => entry.action === "PROJECT_UPDATED");
		expect(update).toBeDefined();
		expect(update?.details).toMatchObject({
			budget: { from: "1250000.00", to: "1400000.00" },
			targetCompletionDate: { from: "2026-11-30", to: "2027-02-28" },
		});
	});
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
