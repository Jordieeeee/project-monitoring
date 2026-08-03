/**
 * Integration test — runs against the real database (`npm run test:integration`).
 *
 * Exercises the actual review actions and queries end to end: the full loop
 * (submit → return → resubmit → approve), the atomicity of a decision, the
 * concurrent-approval race, role refusals and the corrected read scope. Rows
 * are prefixed `__itest3__` and removed before and after the run.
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
const { approveReport, returnReport } = await import("../actions");
const {
	getReportForReview,
	getReviewQueue,
	getReviewQueueCount,
	getReviewTrail,
} = await import("../queries");
const { saveReport } = await import("@/lib/server/reports/actions");
const { getReport } = await import("@/lib/server/reports/queries");

const PREFIX = "__itest3__";
const NAME = `${PREFIX} review ${Date.now()}`;

/** Fixture periods are relative to today, so the test does not rot. */
function shiftPeriod(period: string, months: number): string {
	const year = Number(period.slice(0, 4));
	const month = Number(period.slice(5, 7)) - 1 + months;
	const date = new Date(Date.UTC(year, month, 1));
	return `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, "0")}`;
}

const TODAY = (() => {
	const now = new Date();
	return `${now.getUTCFullYear()}-${`${now.getUTCMonth() + 1}`.padStart(2, "0")}`;
})();
/** Earlier period, approved first so the later one has a trajectory behind it. */
const P_EARLIER = shiftPeriod(TODAY, -1);
/** The period that goes round the return/resubmit loop. */
const P_CURRENT = TODAY;

let admin: SessionUser;
let gm: SessionUser;
let slw: SessionUser;
let viewer: SessionUser;
let projectId: string;

function actAs(user: SessionUser) {
	currentUser = user;
}

function reportForm(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("intent", "submit");
	formData.set("reportId", "");
	formData.set("projectId", projectId);
	formData.set("period", P_CURRENT);
	formData.set("actualPercentage", "52.00");
	formData.set("workAccomplished", "Laid 420 m of 300mm HDPE along Brgy. Darasa.");
	formData.set("issues", "Two days lost to rain.");
	formData.set("remarks", "");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
}

function commentForm(comment?: string): FormData {
	const formData = new FormData();
	if (comment !== undefined) formData.set("comments", comment);
	return formData;
}

/** Snapshot of everything the submitter wrote, to prove review never edits it. */
const CONTENT_SELECT = {
	projectId: true,
	period: true,
	actualPercentage: true,
	workAccomplished: true,
	issues: true,
	remarks: true,
	isCorrection: true,
	correctionReason: true,
	submittedById: true,
	submittedAt: true,
	revisionNo: true,
	supersedesId: true,
} as const;

async function contentOf(id: string) {
	const row = await prisma.progressReport.findUniqueOrThrow({
		where: { id },
		select: CONTENT_SELECT,
	});
	return { ...row, actualPercentage: row.actualPercentage.toString() };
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

/** A fresh SUBMITTED report for one period, created through the real action. */
async function submitFresh(period: string, overrides: Record<string, string> = {}) {
	actAs(slw);
	await expect(
		saveReport({ ok: false }, reportForm({ period, ...overrides })),
	).rejects.toThrow("NEXT_REDIRECT");

	const report = await prisma.progressReport.findFirstOrThrow({
		where: { projectId, period },
		select: { id: true, status: true },
	});
	expect(report.status).toBe("SUBMITTED");
	return report.id;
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

	const project = await prisma.project.create({
		data: {
			name: NAME,
			location: "Brgy. Darasa, Tanauan City",
			budget: "1250000.00",
			contractor: "South Luzon Water",
			startDate: new Date(`${P_EARLIER}-01T00:00:00.000Z`),
			targetCompletionDate: new Date(`${P_CURRENT}-28T00:00:00.000Z`),
			createdById: admin.id,
			targets: {
				create: [
					{ period: P_EARLIER, plannedPercentage: "30.00" },
					{ period: P_CURRENT, plannedPercentage: "60.00" },
				],
			},
		},
		select: { id: true },
	});
	projectId = project.id;
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

beforeEach(() => {
	actAs(gm);
});

describe("the full loop: submit, return, resubmit, approve", () => {
	let reportId: string;
	let submittedContent: Awaited<ReturnType<typeof contentOf>>;

	it("puts a submitted report in the GM's queue, oldest first, with the variance stated", async () => {
		reportId = await submitFresh(P_CURRENT);
		submittedContent = await contentOf(reportId);

		actAs(gm);
		const queue = await getReviewQueue();
		const row = queue.pending.find((candidate) => candidate.id === reportId);

		expect(queue.isReviewer).toBe(true);
		expect(row).toBeDefined();
		expect(row?.actual).toBe("52");
		expect(row?.planned).toBe("60");
		// The GM is never asked to subtract two figures.
		expect(row?.variance?.state).toBe("behind");
		expect(row?.variance?.text).toContain("8.00% behind plan");
		expect(row?.encodedOnBehalf).toBe(false);
		expect(await getReviewQueueCount()).toBeGreaterThan(0);
	});

	it("refuses a return with no comment, leaving the report untouched", async () => {
		actAs(gm);

		const blank = await returnReport(reportId, { ok: false }, commentForm("   "));
		const missing = await returnReport(reportId, { ok: false }, commentForm());

		expect(blank.ok).toBe(false);
		expect(blank.fieldErrors?.comments?.[0]).toContain("reason");
		expect(missing.ok).toBe(false);

		const report = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true },
		});
		expect(report.status).toBe("SUBMITTED");
		expect(
			await prisma.reviewAction.count({ where: { reportId } }),
		).toBe(0);
	});

	it("returns with a comment, atomically, and the submitter's organisation reads it", async () => {
		actAs(gm);
		await expect(
			returnReport(
				reportId,
				{ ok: false },
				commentForm("The 52% does not match the accomplishment sheet. Restate it."),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		const report = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true },
		});
		expect(report.status).toBe("RETURNED");

		const actions = await prisma.reviewAction.findMany({ where: { reportId } });
		expect(actions).toHaveLength(1);
		expect(actions[0].action).toBe("RETURN");
		expect(actions[0].comments).toContain("accomplishment sheet");
		expect(actions[0].actedById).toBe(gm.id);

		const logs = await prisma.activityLog.findMany({
			where: { entityId: reportId, action: "REPORT_RETURNED" },
		});
		expect(logs).toHaveLength(1);
		expect(logs[0].userId).toBe(gm.id);
		expect(logs[0].orgId).toBe(gm.orgId);

		// Nothing the submitter wrote has changed.
		expect(await contentOf(reportId)).toEqual(submittedContent);

		// And SLW can read the comment addressed to them.
		actAs(slw);
		const seen = await getReport(reportId);
		expect(seen?.status).toBe("RETURNED");
		expect(seen?.returnComment?.comment).toContain("accomplishment sheet");
		const trail = await getReviewTrail(reportId);
		expect(trail).toHaveLength(1);
		expect(trail[0].action).toBe("RETURN");
	});

	it("takes the resubmitted report back into the queue and approves it permanently", async () => {
		actAs(slw);
		await expect(
			saveReport(
				{ ok: false },
				reportForm({
					reportId,
					period: P_CURRENT,
					actualPercentage: "58.00",
					workAccomplished: "Restated: 58% cumulative, per the joint survey.",
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		actAs(gm);
		const requeued = await getReviewQueue();
		const row = requeued.pending.find((candidate) => candidate.id === reportId);
		expect(row).toBeDefined();
		expect(row?.isResubmission).toBe(true);

		const forReview = await getReportForReview(reportId);
		expect(forReview).not.toBeNull();
		expect(forReview?.history).toHaveLength(1);
		expect(forReview?.isResubmission).toBe(true);
		expect(forReview?.variance?.text).toContain("2.00% behind plan");

		const resubmitted = await contentOf(reportId);

		await expect(
			approveReport(reportId, { ok: false }, commentForm("Consistent with the survey.")),
		).rejects.toThrow("NEXT_REDIRECT");

		const approved = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true },
		});
		expect(approved.status).toBe("APPROVED");
		expect(await contentOf(reportId)).toEqual(resubmitted);

		const actions = await prisma.reviewAction.findMany({
			where: { reportId },
			orderBy: { actedAt: "asc" },
		});
		expect(actions.map((action) => action.action)).toEqual([
			"RETURN",
			"APPROVE",
		]);
		expect(actions[1].comments).toBe("Consistent with the survey.");

		const logs = await prisma.activityLog.findMany({
			where: { entityId: reportId, action: "REPORT_APPROVED" },
		});
		expect(logs).toHaveLength(1);
	});

	it("locks the approved report everywhere", async () => {
		// No further review decision.
		actAs(gm);
		const again = await approveReport(reportId, { ok: false }, commentForm());
		expect(again.ok).toBe(false);
		expect(again.formError).toContain("already been approved");

		const returned = await returnReport(
			reportId,
			{ ok: false },
			commentForm("Changed my mind."),
		);
		expect(returned.ok).toBe(false);
		expect(
			await prisma.reviewAction.count({ where: { reportId } }),
		).toBe(2);

		// No further edit by the submitter, and none by an administrator.
		for (const user of [slw, admin]) {
			actAs(user);
			const attempt = await saveReport(
				{ ok: false },
				reportForm({
					reportId,
					period: P_CURRENT,
					intent: "draft",
					workAccomplished: "Rewriting after approval",
				}),
			);
			expect(attempt.ok).toBe(false);
		}

		const final = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true, workAccomplished: true },
		});
		expect(final.status).toBe("APPROVED");
		expect(final.workAccomplished).toContain("Restated");

		// It is out of the queue and into the record.
		actAs(gm);
		const queue = await getReviewQueue();
		expect(queue.pending.some((row) => row.id === reportId)).toBe(false);
		expect(queue.approved.some((row) => row.id === reportId)).toBe(true);
		await expect(getReportForReview(reportId)).resolves.toBeNull();
	});
});

describe("two reviewers racing on one report", () => {
	it("yields exactly one review action and one audit row", async () => {
		const reportId = await submitFresh(P_EARLIER, { actualPercentage: "30.00" });
		actAs(gm);

		// Both transactions read the report as SUBMITTED; only the conditional
		// status update decides which one is real.
		const outcomes = await Promise.allSettled([
			approveReport(reportId, { ok: false }, commentForm("First.")),
			approveReport(reportId, { ok: false }, commentForm("Second.")),
		]);

		// The winner redirects; the loser returns a rejection it can show.
		const redirected = outcomes.filter(
			(outcome) =>
				outcome.status === "rejected" &&
				(outcome.reason as Error).message === "NEXT_REDIRECT",
		);
		expect(redirected).toHaveLength(1);

		const refused = outcomes.filter(
			(outcome) => outcome.status === "fulfilled" && outcome.value.ok === false,
		);
		expect(refused).toHaveLength(1);

		expect(await prisma.reviewAction.count({ where: { reportId } })).toBe(1);
		expect(
			await prisma.activityLog.count({
				where: { entityId: reportId, action: "REPORT_APPROVED" },
			}),
		).toBe(1);

		const report = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true },
		});
		expect(report.status).toBe("APPROVED");
	});
});

describe("nobody but the General Manager decides", () => {
	let reportId: string;

	beforeAll(async () => {
		// A period of its own, so the refusals cannot disturb the loop above.
		await prisma.projectTarget.create({
			data: {
				projectId,
				period: shiftPeriod(TODAY, 1),
				plannedPercentage: "90.00",
			},
		});
		reportId = await submitFresh(shiftPeriod(TODAY, 1), {
			actualPercentage: "70.00",
		});
	});

	it.each([
		["ADMIN", () => admin],
		["TWD_VIEWER", () => viewer],
		["SLW_SUBMITTER", () => slw],
	])("%s can neither approve nor return", async (_label, user) => {
		actAs(user());

		await expect(
			approveReport(reportId, { ok: false }, commentForm()),
		).rejects.toThrow("Forbidden");
		await expect(
			returnReport(reportId, { ok: false }, commentForm("Fix it.")),
		).rejects.toThrow("Forbidden");

		expect(await prisma.reviewAction.count({ where: { reportId } })).toBe(0);
		const report = await prisma.progressReport.findUniqueOrThrow({
			where: { id: reportId },
			select: { status: true },
		});
		expect(report.status).toBe("SUBMITTED");
	});

	it.each([
		["ADMIN", () => admin],
		["TWD_VIEWER", () => viewer],
		["SLW_SUBMITTER", () => slw],
	])("%s gets no review queue and no decision screen", async (_label, user) => {
		actAs(user());

		const queue = await getReviewQueue();
		expect(queue.isReviewer).toBe(false);
		expect(queue.pending).toEqual([]);
		expect(await getReviewQueueCount()).toBe(0);
		await expect(getReportForReview(reportId)).resolves.toBeNull();
	});

	it("shows SLW no part of TWD's review surface, and TWD_VIEWER only the record", async () => {
		actAs(slw);
		const slwQueue = await getReviewQueue();
		expect(slwQueue.isTwd).toBe(false);
		expect(slwQueue.pending).toEqual([]);
		expect(slwQueue.approved).toEqual([]);

		// The corrected scope: a viewer cannot read a submission, only an approval.
		actAs(viewer);
		await expect(getReport(reportId)).resolves.toBeNull();
		expect(await getReviewTrail(reportId)).toEqual([]);

		const viewerQueue = await getReviewQueue();
		expect(viewerQueue.pending).toEqual([]);
		expect(
			viewerQueue.approved.every((row) => row.status === "APPROVED"),
		).toBe(true);

		const approvedId = viewerQueue.approved[0]?.id;
		expect(approvedId).toBeDefined();
		if (approvedId) {
			const record = await getReport(approvedId);
			expect(record?.status).toBe("APPROVED");
			const trail = await getReviewTrail(approvedId);
			expect(trail.some((entry) => entry.action === "APPROVE")).toBe(true);
		}
	});
});

describe("the database refuses a reasonless return on its own", () => {
	/**
	 * The mandatory return comment is a rule of the record, not only of the
	 * action: `return_requires_comment` holds even for a write that bypasses
	 * `returnReport` entirely.
	 */
	it.each([[null], [""], ["   "]])(
		"rejects a RETURN review action with comments %j",
		async (comments) => {
			const report = await prisma.progressReport.findFirstOrThrow({
				where: { projectId },
				select: { id: true },
			});

			await expect(
				prisma.reviewAction.create({
					data: {
						reportId: report.id,
						action: "RETURN",
						comments,
						actedById: gm.id,
					},
				}),
			).rejects.toThrow();
		},
	);

	it("accepts an APPROVE review action with no comment", async () => {
		const report = await prisma.progressReport.findFirstOrThrow({
			where: { projectId },
			select: { id: true },
		});

		const created = await prisma.reviewAction.create({
			data: {
				reportId: report.id,
				action: "APPROVE",
				comments: null,
				actedById: gm.id,
			},
			select: { id: true },
		});
		await prisma.reviewAction.delete({ where: { id: created.id } });
	});
});
