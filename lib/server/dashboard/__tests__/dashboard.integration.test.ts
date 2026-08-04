/**
 * Integration test — runs against the real database (`npm run test:integration`).
 *
 * Drives the whole monitoring pipeline through the real submission and review
 * actions and then reads it back through the real dashboard queries: approval
 * discipline, overdue detection, the gap in the curve, revised dates, role
 * scope and the archived filter. Rows are prefixed `__itest4__` and removed
 * before and after the run.
 *
 * Only identity and Next.js request plumbing are faked; `@/lib/prisma` is real.
 * The TWD_VIEWER identity is synthesised because no such account is seeded —
 * `getCurrentUser` is mocked, so only its role and org reach the query scope.
 */

import { config } from "dotenv";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

config({ path: ".env.local" });

/** Mirrors what `getCurrentUser` returns: the user row with its organisation. */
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
const { getMonitoringIndex, getPortfolio, getProjectMonitoring } = await import(
	"../queries"
);
const { saveReport } = await import("@/lib/server/reports/actions");
const { approveReport, returnReport } = await import(
	"@/lib/server/review/actions",
);

const PREFIX = "__itest4__";
const STAMP = Date.now();

/** Fixture periods are relative to today, so the test does not rot. */
function shiftPeriod(period: string, months: number): string {
	const year = Number(period.slice(0, 4));
	const month = Number(period.slice(5, 7)) - 1 + months;
	const date = new Date(Date.UTC(year, month, 1));
	return `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, "0")}`;
}

/** First day of a period, as UTC midnight. */
function periodStart(period: string): Date {
	return new Date(`${period}-01T00:00:00.000Z`);
}

/** Last day of a period, as UTC midnight. */
function periodEnd(period: string): Date {
	const year = Number(period.slice(0, 4));
	const month = Number(period.slice(5, 7));
	return new Date(Date.UTC(year, month, 0));
}

const TODAY = (() => {
	const now = new Date();
	return `${now.getUTCFullYear()}-${`${now.getUTCMonth() + 1}`.padStart(2, "0")}`;
})();

/** Three ended periods and the current one. */
const P3 = shiftPeriod(TODAY, -3); // approved
const P2 = shiftPeriod(TODAY, -2); // the GAP: ended, nothing submitted
const P1 = shiftPeriod(TODAY, -1); // approved
const P0 = TODAY; // current, not ended

let admin: SessionUser;
let gm: SessionUser;
let slw: SessionUser;
let viewer: SessionUser;

/** The project every figure assertion is made against. */
let curveProjectId: string;
/** Dates revised after the fact, for the two-schedule assertions. */
let revisedProjectId: string;
/** Archived, to prove the default portfolio scope. */
let archivedProjectId: string;
/** Its only ended period is returned-and-unresubmitted, nothing else. */
let returnedProjectId: string;

function actAs(user: SessionUser) {
	currentUser = user;
}

function reportForm(
	projectId: string,
	period: string,
	actual: string,
	overrides: Record<string, string> = {},
): FormData {
	const formData = new FormData();
	formData.set("intent", "submit");
	formData.set("reportId", "");
	formData.set("projectId", projectId);
	formData.set("period", period);
	formData.set("actualPercentage", actual);
	formData.set("workAccomplished", `Work for ${period}.`);
	formData.set("issues", `Rain delayed works in ${period}.`);
	formData.set("remarks", "");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
}

/** Submit through the real action and return the report id. */
async function submit(
	projectId: string,
	period: string,
	actual: string,
): Promise<string> {
	actAs(slw);
	await expect(
		saveReport({ ok: false }, reportForm(projectId, period, actual)),
	).rejects.toThrow("NEXT_REDIRECT");

	const report = await prisma.progressReport.findFirstOrThrow({
		where: { projectId, period },
		select: { id: true, status: true },
	});
	expect(report.status).toBe("SUBMITTED");
	return report.id;
}

/** Submit and approve through the real actions. */
async function submitAndApprove(
	projectId: string,
	period: string,
	actual: string,
): Promise<string> {
	const id = await submit(projectId, period, actual);
	actAs(gm);
	// A successful decision redirects, which the mocked `redirect` turns into a throw.
	await expect(
		approveReport(id, { ok: false }, new FormData()),
	).rejects.toThrow("NEXT_REDIRECT");

	const approved = await prisma.progressReport.findUniqueOrThrow({
		where: { id },
		select: { status: true },
	});
	expect(approved.status).toBe("APPROVED");
	return id;
}

async function cleanUp() {
	const projects = await prisma.project.findMany({
		where: { name: { startsWith: PREFIX } },
		select: { id: true },
	});
	const projectIds = projects.map((project) => project.id);
	if (projectIds.length === 0) return;

	const reports = await prisma.progressReport.findMany({
		where: { projectId: { in: projectIds } },
		select: { id: true },
	});
	const reportIds = reports.map((report) => report.id);

	await prisma.reviewAction.deleteMany({ where: { reportId: { in: reportIds } } });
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

beforeAll(async () => {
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

	const baseline = [
		{ period: P3, plannedPercentage: "25.00" },
		{ period: P2, plannedPercentage: "50.00" },
		{ period: P1, plannedPercentage: "75.00" },
		{ period: P0, plannedPercentage: "100.00" },
	];

	const curveProject = await prisma.project.create({
		data: {
			name: `${PREFIX} curve ${STAMP}`,
			location: "Brgy. Darasa, Tanauan City",
			budget: "1250000.00",
			contractor: "South Luzon Water",
			startDate: periodStart(P3),
			targetCompletionDate: periodEnd(P0),
			createdById: admin.id,
			targets: { create: baseline },
		},
		select: { id: true },
	});
	curveProjectId = curveProject.id;

	// Dates already revised: the original target was P1, extended to P0.
	const revisedProject = await prisma.project.create({
		data: {
			name: `${PREFIX} revised ${STAMP}`,
			location: "Brgy. Sambat, Tanauan City",
			budget: "800000.00",
			contractor: "South Luzon Water",
			startDate: periodStart(P3),
			targetCompletionDate: periodEnd(P0),
			originalStartDate: periodStart(P3),
			originalTargetCompletionDate: periodEnd(P1),
			createdById: admin.id,
			targets: {
				create: [
					{ period: P3, plannedPercentage: "33.00" },
					{ period: P2, plannedPercentage: "66.00" },
					{ period: P1, plannedPercentage: "100.00" },
				],
			},
		},
		select: { id: true },
	});
	revisedProjectId = revisedProject.id;

	const archivedProject = await prisma.project.create({
		data: {
			name: `${PREFIX} archived ${STAMP}`,
			location: "Brgy. Pagaspas, Tanauan City",
			budget: "500000.00",
			contractor: "South Luzon Water",
			startDate: periodStart(P3),
			targetCompletionDate: periodEnd(P0),
			status: "ARCHIVED",
			createdById: admin.id,
			targets: { create: [{ period: P3, plannedPercentage: "50.00" }] },
		},
		select: { id: true },
	});
	archivedProjectId = archivedProject.id;

	// A project whose ONLY ended period is P1, so the returned state decides its
	// tier: no earlier period can be overdue and nothing else competes.
	const returnedProject = await prisma.project.create({
		data: {
			name: `${PREFIX} returned ${STAMP}`,
			location: "Brgy. Trapiche, Tanauan City",
			budget: "700000.00",
			contractor: "South Luzon Water",
			startDate: periodStart(P1),
			targetCompletionDate: periodEnd(P0),
			createdById: admin.id,
			targets: {
				create: [
					{ period: P1, plannedPercentage: "50.00" },
					{ period: P0, plannedPercentage: "100.00" },
				],
			},
		},
		select: { id: true },
	});
	returnedProjectId = returnedProject.id;

	// P3 and P1 approved, P2 deliberately left silent: that is the gap.
	await submitAndApprove(curveProjectId, P3, "20.00");
	await submitAndApprove(curveProjectId, P1, "60.00");
	await submitAndApprove(revisedProjectId, P3, "30.00");
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

beforeEach(() => {
	actAs(gm);
});

/** The portfolio row for one of the fixture projects. */
async function rowFor(projectId: string, includeArchived = false) {
	const portfolio = await getPortfolio({ includeArchived });
	return portfolio.rows.find((row) => row.id === projectId) ?? null;
}

describe("the dashboard reads approved reports only", () => {
	it("plots the approved figures and states the variance for the latest of them", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(curveProjectId);
		expect(data).not.toBeNull();

		const byPeriod = new Map(data!.curve.map((point) => [point.period, point]));

		expect(byPeriod.get(P3)).toMatchObject({
			planned: "25",
			actual: "20",
			state: "APPROVED",
		});
		expect(byPeriod.get(P1)).toMatchObject({
			planned: "75",
			actual: "60",
			state: "APPROVED",
		});

		// The headline is the latest APPROVED period against its own baseline.
		expect(data!.summary.latest?.period).toBe(P1);
		expect(data!.summary.variance).toMatchObject({
			scaled: -1500,
			severity: "critical",
			text: "15.00% behind plan",
		});
	});

	it("shows a period with no approved report as a gap, never interpolated", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(curveProjectId);
		const gap = data!.curve.find((point) => point.period === P2);

		expect(gap).toBeDefined();
		// Between 20.00 and 60.00, an interpolator would have written 40.00 here.
		expect(gap!.actual).toBeNull();
		expect(gap!.actualScaled).toBeNull();
		expect(gap!.variance).toBeNull();
		expect(gap!.reportId).toBeNull();
		// The planned side is unaffected: the baseline was always there.
		expect(gap!.planned).toBe("50");
	});

	it("surfaces issues from approved reports without opening them", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(curveProjectId);

		expect(data!.issues.map((issue) => issue.period)).toEqual([P1, P3]);
		expect(data!.issues[0].text).toContain(P1);
		expect(data!.issues[0].reportId).not.toBeNull();
	});

	it("changes no figure when a report is submitted but not yet approved", async () => {
		const before = await getProjectMonitoring(curveProjectId);
		const beforeRow = await rowFor(curveProjectId);

		const submittedId = await submit(curveProjectId, P2, "45.00");

		actAs(gm);
		const after = await getProjectMonitoring(curveProjectId);
		const afterRow = await rowFor(curveProjectId);

		const gap = after!.curve.find((point) => point.period === P2)!;
		// The submitted 45.00 reaches no figure anywhere.
		expect(gap.actual).toBeNull();
		expect(gap.variance).toBeNull();
		expect(after!.summary.latest?.period).toBe(before!.summary.latest?.period);
		expect(after!.summary.variance).toEqual(before!.summary.variance);
		expect(after!.summary.approvedCount).toBe(before!.summary.approvedCount);
		expect(afterRow!.actual).toBe(beforeRow!.actual);
		expect(afterRow!.variance).toEqual(beforeRow!.variance);

		// It moves the process state, and only the process state.
		expect(gap.state).toBe("PENDING_REVIEW");
		expect(after!.summary.pendingPeriods).toEqual([P2]);
		expect(after!.summary.overduePeriods).toEqual([]);
		expect(afterRow!.pendingCount).toBe(1);
		expect(afterRow!.overdueCount).toBe(0);

		// Put the fixture back: the gap is load-bearing for the other tests.
		await prisma.reviewAction.deleteMany({ where: { reportId: submittedId } });
		await prisma.activityLog.deleteMany({ where: { entityId: submittedId } });
		await prisma.progressReport.delete({ where: { id: submittedId } });
	});
});

describe("overdue detection", () => {
	it("flags an ended period with no submission, and leaves the current one alone", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(curveProjectId);
		const byPeriod = new Map(data!.curve.map((point) => [point.period, point]));

		// P2 ended and nothing was ever submitted for it.
		expect(byPeriod.get(P2)!.state).toBe("OVERDUE");
		expect(byPeriod.get(P2)!.hasEnded).toBe(true);
		expect(data!.summary.overduePeriods).toEqual([P2]);

		// The current period has not ended, so it is not overdue.
		expect(byPeriod.get(P0)!.hasEnded).toBe(false);
		expect(byPeriod.get(P0)!.state).toBe("NOT_DUE");
	});

	it("flags it on the portfolio too, as process rather than performance", async () => {
		const row = await rowFor(curveProjectId);

		expect(row!.overdueCount).toBe(1);
		expect(row!.overduePeriods).toEqual([P2]);
		expect(row!.tier).toBe("overdue");

		const portfolio = await getPortfolio();
		expect(portfolio.summary!.projectsOverdue).toBeGreaterThanOrEqual(1);
		// The rollup counts projects, never mixing a period count into a figure.
		expect(portfolio.summary!.overduePeriods).toBeGreaterThanOrEqual(1);
	});

	it("orders the portfolio worst first", async () => {
		const portfolio = await getPortfolio();
		const fixtures = portfolio.rows.filter((row) => row.name.startsWith(PREFIX));

		expect(fixtures.length).toBeGreaterThanOrEqual(2);
		// Both fixtures have overdue periods; the one with more comes first.
		const positions = fixtures.map((row) => row.overdueCount);
		expect([...positions].sort((a, b) => b - a)).toEqual(positions);
	});
});

describe("a returned report that was never resubmitted", () => {
	let returnedReportId: string;

	/** Backdate the RETURN decision so the age is a known quantity. */
	async function ageReturnBy(reportId: string, days: number) {
		const actedAt = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
		await prisma.reviewAction.updateMany({
			where: { reportId, action: "RETURN" },
			data: { actedAt },
		});
		return actedAt;
	}

	it("ages from the date the General Manager returned it", async () => {
		returnedReportId = await submit(returnedProjectId, P1, "40.00");

		actAs(gm);
		const comments = new FormData();
		comments.set("comments", "Figures do not match the attached certification.");
		await expect(
			returnReport(returnedReportId, { ok: false }, comments),
		).rejects.toThrow("NEXT_REDIRECT");

		const returned = await prisma.progressReport.findUniqueOrThrow({
			where: { id: returnedReportId },
			select: { status: true },
		});
		expect(returned.status).toBe("RETURNED");

		await ageReturnBy(returnedReportId, 31);

		actAs(gm);
		const data = await getProjectMonitoring(returnedProjectId);
		const point = data!.curve.find((entry) => entry.period === P1)!;

		expect(point.state).toBe("RETURNED");
		expect(point.daysSinceReturn).toBe(31);
		expect(point.returnedAt).not.toBeNull();
		expect(point.returnIsStale).toBe(true);
		expect(data!.summary.oldestReturn).toMatchObject({ period: P1, days: 31 });
		expect(data!.summary.staleReturnCount).toBe(1);
	});

	it("never counts as progress data on any surface", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(returnedProjectId);
		const point = data!.curve.find((entry) => entry.period === P1)!;

		// 40.00 was submitted and returned. It reaches no figure anywhere.
		expect(point.actual).toBeNull();
		expect(point.actualScaled).toBeNull();
		expect(point.variance).toBeNull();
		expect(point.reportId).toBeNull();
		expect(data!.summary.approvedCount).toBe(0);
		expect(data!.summary.latest).toBeNull();
		expect(data!.summary.variance).toBeNull();

		const row = await rowFor(returnedProjectId);
		expect(row!.actual).toBeNull();
		expect(row!.variance).toBeNull();
		expect(row!.approvedCount).toBe(0);
	});

	it("surfaces and ages on the portfolio, ranked in the returned tier", async () => {
		const row = await rowFor(returnedProjectId);

		expect(row!.tier).toBe("returned");
		expect(row!.returnedCount).toBe(1);
		expect(row!.returnedPeriods).toEqual([P1]);
		expect(row!.returnAgeDays).toBe(31);
		expect(row!.oldestReturnPeriod).toBe(P1);
		expect(row!.staleReturnCount).toBe(1);
		// Not overdue: SLW did submit, and TWD holds that submission.
		expect(row!.overdueCount).toBe(0);
		expect(row!.pendingCount).toBe(0);
	});

	it("counts into the portfolio rollup, apart from overdue", async () => {
		const portfolio = await getPortfolio();

		expect(portfolio.summary!.projectsAwaitingResubmission).toBeGreaterThanOrEqual(1);
		expect(portfolio.summary!.returnedPeriods).toBeGreaterThanOrEqual(1);
		expect(portfolio.summary!.oldestReturnDays).toBeGreaterThanOrEqual(31);
	});

	it("ranks above a merely-behind project and below a silent one", async () => {
		const portfolio = await getPortfolio();
		const order = portfolio.rows.map((row) => row.id);

		// The curve fixture has an overdue period; this one has a return.
		expect(order.indexOf(curveProjectId)).toBeLessThan(
			order.indexOf(returnedProjectId),
		);
		// And the returned project is not stranded at the bottom.
		const tiers = portfolio.rows.map((row) => row.tier);
		const returnedAt = order.indexOf(returnedProjectId);
		expect(tiers.slice(returnedAt + 1)).not.toContain("overdue");
	});

	it("shows South Luzon Water their own outstanding correction, aged", async () => {
		actAs(slw);
		const index = await getMonitoringIndex();
		const row = index.rows.find((entry) => entry.id === returnedProjectId);

		expect(row!.returnedCount).toBe(1);
		expect(row!.returnAgeDays).toBe(31);
		// Their obligation, not a TWD rollup and not a comparison figure.
		expect(row).not.toHaveProperty("variance");
	});

	it("clears completely when South Luzon Water resubmits", async () => {
		actAs(slw);
		const resubmit = new FormData();
		resubmit.set("intent", "submit");
		resubmit.set("reportId", returnedReportId);
		resubmit.set("projectId", returnedProjectId);
		resubmit.set("period", P1);
		resubmit.set("actualPercentage", "48.00");
		resubmit.set("workAccomplished", "Corrected against the certification.");
		resubmit.set("issues", "");
		resubmit.set("remarks", "");
		await expect(saveReport({ ok: false }, resubmit)).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		// The RETURN ReviewAction is append-only and still there.
		expect(
			await prisma.reviewAction.count({
				where: { reportId: returnedReportId, action: "RETURN" },
			}),
		).toBe(1);

		actAs(gm);
		const data = await getProjectMonitoring(returnedProjectId);
		const point = data!.curve.find((entry) => entry.period === P1)!;

		// Status decides, not the surviving decision row.
		expect(point.state).toBe("PENDING_REVIEW");
		expect(point.returnedAt).toBeNull();
		expect(point.daysSinceReturn).toBeNull();
		expect(point.returnIsStale).toBe(false);
		expect(data!.summary.returnedPeriods).toEqual([]);
		expect(data!.summary.oldestReturn).toBeNull();
		expect(data!.summary.staleReturnCount).toBe(0);

		const row = await rowFor(returnedProjectId);
		expect(row!.returnedCount).toBe(0);
		expect(row!.returnAgeDays).toBeNull();
		expect(row!.tier).not.toBe("returned");
		expect(row!.pendingCount).toBe(1);
		// Still not progress: it is submitted, not approved.
		expect(row!.actual).toBeNull();
		expect(row!.approvedCount).toBe(0);
	});
});

describe("a project whose dates were revised", () => {
	it("reports its position against both the original and the revised schedule", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(revisedProjectId);

		expect(data!.project.datesRevised).toBe(true);
		expect(data!.schedules).toHaveLength(2);

		const [revised, original] = data!.schedules;
		expect(revised.which).toBe("revised");
		expect(original.which).toBe("original");
		expect(original.targetCompletionDate.getTime()).toBeLessThan(
			revised.targetCompletionDate.getTime(),
		);

		// The same approved figure, measured against two schedules: the shorter
		// original schedule is further consumed, so it reads worse.
		expect(original.elapsedScaled).toBeGreaterThan(revised.elapsedScaled);
		expect(original.againstScaled).toBeLessThan(revised.againstScaled!);
		expect(original.text).toContain("original schedule");
		expect(revised.text).toContain("revised schedule");
	});

	it("still measures variance against the locked baseline, not the new dates", async () => {
		actAs(gm);
		const data = await getProjectMonitoring(revisedProjectId);
		const p3 = data!.curve.find((point) => point.period === P3)!;

		// 30.00 approved against the baseline's 33.00 for that period.
		expect(p3.planned).toBe("33");
		expect(p3.actual).toBe("30");
		expect(p3.variance).toMatchObject({ scaled: -300, state: "behind" });
	});

	it("carries the revised dates onto the portfolio row", async () => {
		const row = await rowFor(revisedProjectId);
		expect(row!.datesRevised).toBe(true);
		expect(row!.originalTargetCompletionDate).not.toBeNull();
		expect(row!.schedules).toHaveLength(2);
	});
});

describe("archived projects", () => {
	it("are out of the portfolio by default and in it with the filter", async () => {
		expect(await rowFor(archivedProjectId)).toBeNull();
		expect(await rowFor(archivedProjectId, true)).not.toBeNull();
	});

	it("stay out of the performance rollup even when listed", async () => {
		const withArchived = await getPortfolio({ includeArchived: true });
		const withoutArchived = await getPortfolio();

		expect(withArchived.rows.length).toBeGreaterThan(withoutArchived.rows.length);
		// The summary describes active projects in both cases.
		expect(withArchived.summary!.total).toBe(withoutArchived.summary!.total);
	});

	it("are unreachable for South Luzon Water, filter or not", async () => {
		actAs(slw);
		expect(await getProjectMonitoring(archivedProjectId)).toBeNull();

		const index = await getMonitoringIndex();
		expect(index.rows.map((row) => row.id)).not.toContain(archivedProjectId);
	});
});

describe("role scope", () => {
	it("gives South Luzon Water its own drill-down and no portfolio at all", async () => {
		actAs(slw);

		const portfolio = await getPortfolio();
		expect(portfolio.isTwd).toBe(false);
		expect(portfolio.rows).toEqual([]);
		expect(portfolio.summary).toBeNull();
		expect(portfolio.awaitingReview).toBeNull();

		const data = await getProjectMonitoring(curveProjectId);
		expect(data).not.toBeNull();
		// Same curve, same figures — it is their own trajectory.
		expect(data!.summary.variance).toMatchObject({ scaled: -1500 });
		expect(data!.curve.find((point) => point.period === P2)!.state).toBe(
			"OVERDUE",
		);
		expect(data!.isTwd).toBe(false);

		const index = await getMonitoringIndex();
		const row = index.rows.find((entry) => entry.id === curveProjectId);
		expect(row).toBeDefined();
		expect(row!.overdueCount).toBe(1);
		// The index carries obligation, never a comparison figure.
		expect(row).not.toHaveProperty("variance");
		expect(row).not.toHaveProperty("actual");
	});

	it("gives a viewer the portfolio and the drill-down but no review queue count", async () => {
		actAs(viewer);

		const portfolio = await getPortfolio();
		expect(portfolio.isTwd).toBe(true);
		expect(portfolio.rows.some((row) => row.id === curveProjectId)).toBe(true);
		expect(portfolio.awaitingReview).toBeNull();

		const data = await getProjectMonitoring(curveProjectId);
		expect(data!.summary.variance).toMatchObject({ scaled: -1500 });
		// A viewer can still tell silence apart from a decision not yet made.
		expect(data!.summary.overduePeriods).toEqual([P2]);
	});

	it("gives the General Manager the queue count, and the administrator none", async () => {
		actAs(gm);
		expect((await getPortfolio()).awaitingReview).not.toBeNull();

		actAs(admin);
		expect((await getPortfolio()).awaitingReview).toBeNull();
	});
});
