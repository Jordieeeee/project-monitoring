/**
 * Cross-organisation authorization for the project registry.
 *
 * This test exists because an authorization bug here means one organisation
 * reads or edits another's data. It asserts the checks that live in the data
 * layer — not the UI, which is never a control.
 *
 * Prisma is faked, but the fake *evaluates* the `where` clause the query
 * builds. A scope that is missing from `where` therefore fails the test,
 * which is the property we actually care about.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; status: string; [key: string]: unknown };

const PROJECTS: Row[] = [
	{
		id: "project-ongoing",
		status: "ONGOING",
		name: "Pipe replacement",
		targets: [],
		_count: { reports: 0, targets: 0 },
	},
	{
		id: "project-archived",
		status: "ARCHIVED",
		name: "Old reservoir",
		targets: [],
		_count: { reports: 0, targets: 0 },
	},
];

const TWD_ORG = "org-twd";
const SLW_ORG = "org-slw";

const USERS = {
	admin: { id: "u-admin", orgId: TWD_ORG, role: "ADMIN", isActive: true },
	gm: { id: "u-gm", orgId: TWD_ORG, role: "GM", isActive: true },
	viewer: { id: "u-viewer", orgId: TWD_ORG, role: "TWD_VIEWER", isActive: true },
	slw: { id: "u-slw", orgId: SLW_ORG, role: "SLW_SUBMITTER", isActive: true },
} as const;

/** Minimal evaluator for the `where` shapes the queries actually build. */
function matches(row: Row, where: unknown): boolean {
	if (!where || typeof where !== "object") return true;
	const clause = where as Record<string, unknown>;

	if (Array.isArray(clause.AND)) {
		return clause.AND.every((part) => matches(row, part));
	}
	if (typeof clause.id === "string" && row.id !== clause.id) return false;
	if (clause.status !== undefined) {
		const status = clause.status as string | { not?: string; in?: string[] };
		if (typeof status === "string" && row.status !== status) return false;
		if (typeof status === "object" && status !== null) {
			if (status.not !== undefined && row.status === status.not) return false;
			if (status.in !== undefined && !status.in.includes(row.status)) {
				return false;
			}
		}
	}
	return true;
}

const findMany = vi.fn(async ({ where }: { where?: unknown }) =>
	PROJECTS.filter((row) => matches(row, where)),
);
const findFirst = vi.fn(
	async ({ where }: { where?: unknown }) =>
		PROJECTS.find((row) => matches(row, where)) ?? null,
);
const groupBy = vi.fn(async ({ where }: { where?: unknown }) =>
	PROJECTS.filter((row) => matches(row, where)).map((row) => ({
		status: row.status,
		_count: { _all: 1 },
	})),
);

/** The project as `updateProject` reads it inside the transaction. */
const EXISTING_PROJECT = {
	name: "Pipe replacement",
	location: "Brgy. Darasa, Tanauan City",
	contractor: "South Luzon Water",
	budget: "1250000.00",
	startDate: new Date("2026-09-01T00:00:00.000Z"),
	targetCompletionDate: new Date("2026-11-30T00:00:00.000Z"),
	originalStartDate: null as Date | null,
	originalTargetCompletionDate: null as Date | null,
	status: "ONGOING",
	targets: [
		{ period: "2026-09", plannedPercentage: "33.33" },
		{ period: "2026-10", plannedPercentage: "66.67" },
		{ period: "2026-11", plannedPercentage: "100.00" },
	],
};

const tx = {
	project: {
		create: vi.fn(async () => ({ id: "new-project" })),
		update: vi.fn(async () => ({})),
		findUnique: vi.fn(async () => ({ ...EXISTING_PROJECT })),
	},
	projectTarget: {
		deleteMany: vi.fn(async () => ({ count: 0 })),
		createMany: vi.fn(async () => ({ count: 0 })),
	},
	progressReport: { count: vi.fn(async () => 0) },
	activityLog: { create: vi.fn(async () => ({})) },
};

const transaction = vi.fn(async (callback: (client: typeof tx) => unknown) =>
	callback(tx),
);

const reportCount = vi.fn(async () => 0);
const getCurrentUser = vi.fn();

vi.mock("@/lib/auth", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/prisma", () => ({
	prisma: {
		project: { findMany, findFirst, groupBy },
		progressReport: { count: () => reportCount() },
		$transaction: (callback: (client: typeof tx) => unknown) =>
			transaction(callback),
	},
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: vi.fn(() => {
		throw new Error("NEXT_REDIRECT");
	}),
}));
vi.mock("next/headers", () => ({
	headers: async () => ({ get: () => null }),
}));

const { createProject, updateProject, archiveProject } = await import(
	"../actions"
);
const { listProjects, getProject } = await import("../queries");

function signedInAs(user: (typeof USERS)[keyof typeof USERS]) {
	getCurrentUser.mockResolvedValue(user);
}

const DEFAULT_BASELINE = [
	{ period: "2026-09", plannedPercentage: "33.33" },
	{ period: "2026-10", plannedPercentage: "66.67" },
	{ period: "2026-11", plannedPercentage: "100.00" },
];

function validProjectForm(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("name", "Replacement of 300mm transmission line");
	formData.set("location", "Brgy. Darasa, Tanauan City");
	formData.set("contractor", "South Luzon Water");
	formData.set("budget", "1,250,000.00");
	formData.set("startDate", "2026-09-01");
	formData.set("targetCompletionDate", "2026-11-30");
	formData.set("baseline", JSON.stringify(DEFAULT_BASELINE));
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
}

/** Simulate progress reports existing for the project under edit. */
function withReports(count: number) {
	reportCount.mockResolvedValue(count);
	tx.progressReport.count.mockResolvedValue(count);
}

beforeEach(() => {
	vi.clearAllMocks();
	tx.project.findUnique.mockResolvedValue({ ...EXISTING_PROJECT });
	withReports(0);
});

describe("SLW_SUBMITTER cannot mutate the registry", () => {
	it("is rejected when creating a project, before any database write", async () => {
		signedInAs(USERS.slw);

		await expect(
			createProject({ ok: false }, validProjectForm()),
		).rejects.toThrow("Forbidden");
		expect(transaction).not.toHaveBeenCalled();
		expect(tx.project.create).not.toHaveBeenCalled();
	});

	it("is rejected when editing a project", async () => {
		signedInAs(USERS.slw);

		await expect(
			updateProject("project-ongoing", { ok: false }, validProjectForm()),
		).rejects.toThrow("Forbidden");
		expect(transaction).not.toHaveBeenCalled();
		expect(tx.project.update).not.toHaveBeenCalled();
	});

	it("is rejected when archiving a project", async () => {
		signedInAs(USERS.slw);

		await expect(
			archiveProject("project-ongoing", { ok: false }, new FormData()),
		).rejects.toThrow("Forbidden");
		expect(transaction).not.toHaveBeenCalled();
		expect(tx.project.update).not.toHaveBeenCalled();
	});

	it("rejects on role, not organisation: GM and TWD_VIEWER cannot create either", async () => {
		for (const user of [USERS.gm, USERS.viewer]) {
			signedInAs(user);
			await expect(
				createProject({ ok: false }, validProjectForm()),
			).rejects.toThrow("Forbidden");
		}
		expect(transaction).not.toHaveBeenCalled();
	});
});

describe("SLW_SUBMITTER read scope is enforced in the query", () => {
	it("never lists archived projects", async () => {
		signedInAs(USERS.slw);

		const { projects } = await listProjects();

		expect(projects.map((project) => project.id)).toEqual(["project-ongoing"]);
		expect(findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					AND: expect.arrayContaining([{ status: { not: "ARCHIVED" } }]),
				}),
			}),
		);
	});

	it("returns nothing when an archived project is requested by id", async () => {
		signedInAs(USERS.slw);

		await expect(getProject("project-archived")).resolves.toBeNull();
	});

	it("cannot widen its own scope through the status filter", async () => {
		signedInAs(USERS.slw);

		const { projects } = await listProjects({ status: "ARCHIVED" });

		expect(projects).toEqual([]);
	});

	it("still reads projects that are in scope", async () => {
		signedInAs(USERS.slw);

		const project = await getProject("project-ongoing");

		expect(project?.id).toBe("project-ongoing");
	});
});

describe("TWD roles read the whole registry", () => {
	it.each([
		["ADMIN", USERS.admin],
		["GM", USERS.gm],
		["TWD_VIEWER", USERS.viewer],
	])("%s sees archived projects too", async (_label, user) => {
		signedInAs(user);

		const { projects } = await listProjects();
		expect(projects).toHaveLength(PROJECTS.length);
		await expect(getProject("project-archived")).resolves.not.toBeNull();
	});
});

describe("ADMIN mutations", () => {
	it("writes the project and its audit log in one transaction", async () => {
		signedInAs(USERS.admin);

		await expect(
			createProject({ ok: false }, validProjectForm()),
		).rejects.toThrow("NEXT_REDIRECT"); // success path ends in redirect()

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(tx.project.create).toHaveBeenCalledTimes(1);
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					userId: USERS.admin.id,
					orgId: TWD_ORG,
					entityType: "Project",
					action: "PROJECT_CREATED",
				}),
			}),
		);
	});

	it("keeps descriptive fields and budget editable once reports exist, logging both values", async () => {
		signedInAs(USERS.admin);
		withReports(2);

		await expect(
			updateProject(
				"project-ongoing",
				{ ok: false },
				validProjectForm({
					contractor: "South Luzon Water Inc.",
					budget: "1,400,000.00",
					baseline: "", // the form omits a locked baseline
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(tx.project.update).toHaveBeenCalledTimes(1);
		expect(tx.projectTarget.deleteMany).not.toHaveBeenCalled();
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					action: "PROJECT_UPDATED",
					details: expect.objectContaining({
						contractor: {
							from: "South Luzon Water",
							to: "South Luzon Water Inc.",
						},
						budget: { from: "1250000.00", to: "1400000.00" },
					}),
				}),
			}),
		);
	});

	it("preserves the original target completion date the first time it is revised", async () => {
		signedInAs(USERS.admin);
		withReports(1);

		await expect(
			updateProject(
				"project-ongoing",
				{ ok: false },
				validProjectForm({
					targetCompletionDate: "2027-02-28",
					baseline: "",
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(tx.project.update).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					originalTargetCompletionDate:
						EXISTING_PROJECT.targetCompletionDate,
				}),
			}),
		);
	});

	it("rejects a baseline submitted while the baseline is locked", async () => {
		signedInAs(USERS.admin);
		withReports(1);

		const result = await updateProject(
			"project-ongoing",
			{ ok: false },
			validProjectForm(), // still carries the baseline JSON
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.baseline?.[0]).toContain("locked");
		expect(tx.projectTarget.deleteMany).not.toHaveBeenCalled();
		expect(tx.project.update).not.toHaveBeenCalled();
	});

	it("rejects a baseline change if a report is filed mid-edit", async () => {
		signedInAs(USERS.admin);
		reportCount.mockResolvedValue(0); // form rendered unlocked
		tx.progressReport.count.mockResolvedValue(1); // report filed since

		const result = await updateProject(
			"project-ongoing",
			{ ok: false },
			validProjectForm(),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("now locked");
		expect(tx.project.update).not.toHaveBeenCalled();
	});

	it("returns field errors instead of throwing on invalid input", async () => {
		signedInAs(USERS.admin);
		const formData = validProjectForm();
		formData.set(
			"baseline",
			JSON.stringify([
				{ period: "2026-09", plannedPercentage: "50.00" },
				{ period: "2026-10", plannedPercentage: "20.00" },
				{ period: "2026-11", plannedPercentage: "100.00" },
			]),
		);

		const result = await createProject({ ok: false }, formData);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.baseline?.[0]).toContain("cannot go down");
		expect(transaction).not.toHaveBeenCalled();
	});
});
