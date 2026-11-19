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
    deletedAt: null,
		name: "Pipe replacement",
		targets: [],
		_count: { reports: 0, targets: 0 },
	},
	{
		id: "project-archived",
		status: "ARCHIVED",
    deletedAt: null,
		name: "Old reservoir",
		targets: [],
		_count: { reports: 0, targets: 0 },
	},
  { id: "project-deleted", status: "ONGOING", name: "Deleted project", deletedAt: new Date(), targets: [] },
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
	if (clause.deletedAt === null && row.deletedAt != null) return false;
  if (clause.deletedAt && row.deletedAt == null) return false;
  if (clause.id && typeof clause.id === "object" && !(clause.id as { in: string[] }).in.includes(row.id)) return false;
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

/** The project as the actions read it inside the transaction. */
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
  $queryRaw: vi.fn(async () => [{ id: "project-1" }]),
	project: {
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

const { archiveProject } = await import(
	"../actions"
);
const { listProjects, getProject } = await import("../queries");

function signedInAs(user: (typeof USERS)[keyof typeof USERS]) {
	getCurrentUser.mockResolvedValue(user);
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
	it("is rejected when archiving a project", async () => {
		signedInAs(USERS.slw);

		await expect(
			archiveProject("project-ongoing", { ok: false }, new FormData()),
		).rejects.toThrow("Forbidden");
		expect(transaction).not.toHaveBeenCalled();
		expect(tx.project.update).not.toHaveBeenCalled();
	});

});

describe("retired project scopes", () => {
  it("never grants a retired role a project scope", async () => {
    const { projectScopeFor } = await import("../queries");
    expect(projectScopeFor("SLW_SUBMITTER")).toEqual({ id: { in: [] } });
    expect(projectScopeFor("TWD_VIEWER")).toEqual({ id: { in: [] } });
  });
});

describe("TWD roles read the whole registry", () => {
	it.each([
		["ADMIN", USERS.admin],
		["GM", USERS.gm],
	])("%s sees archived projects too", async (_label, user) => {
		signedInAs(user);

		const { projects } = await listProjects();
		expect(projects).toHaveLength(PROJECTS.length - 1);
		await expect(getProject("project-archived")).resolves.not.toBeNull();
	});
});

 describe("A stray deletedAt row (project trash is retired)", () => {
  it.each([["ADMIN", USERS.admin], ["GM", USERS.gm]])("stays out of %s's lists and details", async (_label, user) => {
    signedInAs(user);
    expect((await listProjects()).projects.map(p => p.id)).not.toContain("project-deleted");
    expect(await getProject("project-deleted")).toBeNull();
  });
 });
