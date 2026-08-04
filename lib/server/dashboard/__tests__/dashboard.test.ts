/**
 * Authorization and data discipline for the monitoring reads (mocked Prisma).
 *
 * This file asserts the SHAPE of the queries — which statuses they ask for and
 * which columns they select — because that shape is what guarantees the module's
 * central rule: an unapproved figure is never loaded, so it can never reach a
 * chart. The live-database counterpart is `dashboard.integration.test.ts`.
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

const projectFindMany = vi.fn(async (_args: unknown) => [] as unknown[]);
const projectFindFirst = vi.fn(async (_args: unknown) => null as unknown);
const reportFindMany = vi.fn(async (_args: unknown) => [] as unknown[]);
const reportCount = vi.fn(async (_args: unknown) => 7);
const getCurrentUser = vi.fn();

vi.mock("@/lib/auth", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/prisma", () => ({
	prisma: {
		project: {
			findMany: (args: unknown) => projectFindMany(args as never),
			findFirst: (args: unknown) => projectFindFirst(args as never),
		},
		progressReport: {
			findMany: (args: unknown) => reportFindMany(args as never),
			count: (args: unknown) => reportCount(args as never),
		},
	},
}));

const { getMonitoringIndex, getPortfolio, getProjectMonitoring } = await import(
	"../queries"
);

type AnyArgs = {
	where?: Record<string, unknown> & { OR?: unknown };
	select?: Record<string, unknown>;
};

/** The two report reads, told apart by the status they ask for. */
function reportCalls() {
	const calls = reportFindMany.mock.calls.map(
		([args]) => args as unknown as AnyArgs,
	);
	const approved = calls.find(
		(call) => (call.where as { status?: string })?.status === "APPROVED",
	);
	const workflow = calls.find((call) => Array.isArray(call.where?.AND));
	return { calls, approved, workflow };
}

const PROJECT = {
	id: "project-1",
	name: "Darasa pipe replacement",
	location: "Brgy. Darasa",
	contractor: "South Luzon Water",
	budget: { toString: () => "1250000.00" },
	status: "ONGOING",
	startDate: new Date("2026-05-01T00:00:00.000Z"),
	targetCompletionDate: new Date("2026-12-31T00:00:00.000Z"),
	originalStartDate: null,
	originalTargetCompletionDate: null,
	targets: [
		{ period: "2026-05", plannedPercentage: { toString: () => "20.00" } },
	],
};

beforeEach(() => {
	vi.clearAllMocks();
	projectFindMany.mockResolvedValue([]);
	projectFindFirst.mockResolvedValue(null);
	reportFindMany.mockResolvedValue([]);
	reportCount.mockResolvedValue(7);
});

describe("portfolio scope", () => {
	it("is TWD-only: South Luzon Water gets nothing and no query runs", async () => {
		getCurrentUser.mockResolvedValue(USERS.slw);

		const portfolio = await getPortfolio();

		expect(portfolio.isTwd).toBe(false);
		expect(portfolio.rows).toEqual([]);
		expect(portfolio.summary).toBeNull();
		expect(portfolio.awaitingReview).toBeNull();
		// Not "filtered to nothing" — never asked.
		expect(projectFindMany).not.toHaveBeenCalled();
		expect(reportFindMany).not.toHaveBeenCalled();
	});

	it.each([
		["GM", USERS.gm],
		["ADMIN", USERS.admin],
		["TWD_VIEWER", USERS.viewer],
	])("builds the portfolio for %s", async (_role, user) => {
		getCurrentUser.mockResolvedValue(user);
		projectFindMany.mockResolvedValue([PROJECT]);

		const portfolio = await getPortfolio();

		expect(portfolio.isTwd).toBe(true);
		expect(portfolio.rows).toHaveLength(1);
		expect(portfolio.summary?.total).toBe(1);
	});

	it("gives the review queue count to the GM and to nobody else", async () => {
		getCurrentUser.mockResolvedValue(USERS.gm);
		expect((await getPortfolio()).awaitingReview).toBe(7);

		vi.clearAllMocks();
		reportCount.mockResolvedValue(7);
		getCurrentUser.mockResolvedValue(USERS.viewer);
		expect((await getPortfolio()).awaitingReview).toBeNull();
		expect(reportCount).not.toHaveBeenCalled();

		vi.clearAllMocks();
		reportCount.mockResolvedValue(7);
		getCurrentUser.mockResolvedValue(USERS.admin);
		expect((await getPortfolio()).awaitingReview).toBeNull();
		expect(reportCount).not.toHaveBeenCalled();
	});

	it("excludes archived projects by default and includes them on request", async () => {
		getCurrentUser.mockResolvedValue(USERS.gm);

		await getPortfolio();
		const scoped = projectFindMany.mock.calls[0][0] as unknown as AnyArgs;
		expect(scoped.where?.AND).toContainEqual({ status: { not: "ARCHIVED" } });

		vi.clearAllMocks();
		await getPortfolio({ includeArchived: true });
		const widened = projectFindMany.mock.calls[0][0] as unknown as AnyArgs;
		expect(widened.where?.AND).not.toContainEqual({ status: { not: "ARCHIVED" } });
	});
});

describe("data discipline: what the queries are allowed to load", () => {
	beforeEach(() => {
		getCurrentUser.mockResolvedValue(USERS.gm);
		projectFindMany.mockResolvedValue([PROJECT]);
	});

	it("reads figures only from approved reports", async () => {
		await getPortfolio();
		const { approved } = reportCalls();

		expect(approved?.where?.status).toBe("APPROVED");
		expect(approved?.select?.actualPercentage).toBe(true);
	});

	it("reads unapproved reports as workflow state with no figures at all", async () => {
		await getPortfolio();
		const { workflow } = reportCalls();

		expect(workflow).toBeDefined();
		const statusFilter = (workflow?.where?.AND as Record<string, unknown>[])[0] as {
			status: { in: string[] };
		};
		expect(statusFilter.status.in).toEqual(["DRAFT", "SUBMITTED", "RETURNED"]);

		// The whole guarantee: no figure and no reported text is even selected.
		expect(workflow?.select).toBeDefined();
		expect(workflow?.select).not.toHaveProperty("actualPercentage");
		expect(workflow?.select).not.toHaveProperty("issues");
		expect(workflow?.select).not.toHaveProperty("workAccomplished");
		expect(workflow?.select).not.toHaveProperty("remarks");
	});

	it("reads only the RETURN timestamp for aging — never the GM's comment", async () => {
		await getPortfolio();
		const { workflow } = reportCalls();

		const reviewActions = (
			workflow?.select as { reviewActions?: Record<string, unknown> }
		)?.reviewActions;
		expect(reviewActions).toBeDefined();
		expect(reviewActions).toMatchObject({
			where: { action: "RETURN" },
			take: 1,
			select: { actedAt: true },
		});
		// The reason TWD gave is the submitter's to read on the report itself.
		expect(reviewActions?.select).not.toHaveProperty("comments");
	});

	it("gives every TWD role the full workflow scope, including the viewer", async () => {
		// A viewer must be able to tell "nobody reported" from "awaiting the GM"
		// without ever being shown the unapproved figure — which the select above
		// makes impossible regardless of scope.
		for (const user of [USERS.gm, USERS.admin, USERS.viewer]) {
			vi.clearAllMocks();
			projectFindMany.mockResolvedValue([PROJECT]);
			getCurrentUser.mockResolvedValue(user);

			await getPortfolio();
			const { workflow } = reportCalls();
			expect((workflow?.where?.AND as Record<string, unknown>[])[1]).toEqual({});
		}
	});

	it("keeps South Luzon Water on its own report scope for workflow state", async () => {
		vi.clearAllMocks();
		projectFindMany.mockResolvedValue([PROJECT]);
		getCurrentUser.mockResolvedValue(USERS.slw);

		await getMonitoringIndex();
		const { workflow } = reportCalls();
		const slwScope = (workflow?.where?.AND as Record<string, unknown>[])[1];

		// module 2's scope: a TWD administrator's unsubmitted draft stays hidden.
		expect(slwScope).toMatchObject({
			project: { status: { not: "ARCHIVED" } },
		});
		expect(slwScope?.OR).toEqual([
			{ status: { not: "DRAFT" } },
			{ submittedBy: { orgId: SLW_ORG } },
		]);
	});
});

describe("the drill-down", () => {
	it("returns null for a project outside the caller's scope", async () => {
		getCurrentUser.mockResolvedValue(USERS.slw);
		projectFindFirst.mockResolvedValue(null);

		expect(await getProjectMonitoring("project-1")).toBeNull();
	});

	it("scopes archived projects away from South Luzon Water", async () => {
		getCurrentUser.mockResolvedValue(USERS.slw);
		await getProjectMonitoring("project-1");

		const args = projectFindFirst.mock.calls[0][0] as unknown as AnyArgs;
		expect(args.where?.AND).toEqual([
			{ id: "project-1" },
			{ status: { not: "ARCHIVED" } },
		]);
	});

	it("does not scope archived projects away from TWD", async () => {
		getCurrentUser.mockResolvedValue(USERS.viewer);
		await getProjectMonitoring("project-1");

		const args = projectFindFirst.mock.calls[0][0] as unknown as AnyArgs;
		expect(args.where?.AND).toEqual([{ id: "project-1" }, {}]);
	});

	it("resolves the same drill-down shape for SLW as for TWD", async () => {
		getCurrentUser.mockResolvedValue(USERS.slw);
		projectFindFirst.mockResolvedValue(PROJECT);

		const data = await getProjectMonitoring("project-1");

		expect(data).not.toBeNull();
		expect(data?.isTwd).toBe(false);
		expect(data?.curve.length).toBeGreaterThan(0);
		expect(data?.hasBaseline).toBe(true);
		// No portfolio rollup and no queue count exist on this shape at all.
		expect(data).not.toHaveProperty("awaitingReview");
		expect(data).not.toHaveProperty("summary.total");
	});
});
