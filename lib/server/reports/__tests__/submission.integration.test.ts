/**
 * Integration test — runs against the real database (`npm run test:integration`).
 *
 * Exercises the actual actions and queries: cross-organisation visibility, the
 * submission lock, duplicate periods, the backwards-accomplishment rule and
 * archived projects. Rows are prefixed `__itest2__` and removed before and
 * after the run.
 *
 * Only identity and Next.js request plumbing are faked; `@/lib/prisma` is real.
 * The TWD_VIEWER identity is synthesised because no such account is seeded —
 * `getCurrentUser` is mocked, so only its role and org reach the query scope.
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
const { saveReport } = await import("../actions");
const { getReport, getReportInbox } = await import("../queries");

const PREFIX = "__itest2__";
const NAME = `${PREFIX} submission ${Date.now()}`;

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
/** Elapsed, never reported -> overdue. */
const P_OVERDUE = shiftPeriod(TODAY, -2);
/** Elapsed, carries the report that gets approved. */
const P_APPROVED = shiftPeriod(TODAY, -1);
/** The current period. */
const P_CURRENT = TODAY;
/** Not yet started. */
const P_FUTURE = shiftPeriod(TODAY, 1);

let admin: SessionUser;
let gm: SessionUser;
let slw: SessionUser;
let viewer: SessionUser;
let projectId: string;
let archivedProjectId: string;
let slwDraftId: string;
let adminDraftId: string;

function actAs(user: SessionUser) {
	currentUser = user;
}

function form(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("intent", "draft");
	formData.set("reportId", "");
	formData.set("projectId", projectId);
	formData.set("period", P_APPROVED);
	formData.set("actualPercentage", "28.00");
	formData.set("workAccomplished", "Laid 420 m of 300mm HDPE along Brgy. Darasa.");
	formData.set("issues", "");
	formData.set("remarks", "");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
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
	viewer = { id: gm.id, orgId: gm.orgId, role: "TWD_VIEWER" };

	const project = await prisma.project.create({
		data: {
			name: NAME,
			location: "Brgy. Darasa, Tanauan City",
			budget: "1250000.00",
			contractor: "South Luzon Water",
			startDate: new Date(`${P_OVERDUE}-01T00:00:00.000Z`),
			targetCompletionDate: new Date(`${P_FUTURE}-28T00:00:00.000Z`),
			createdById: admin.id,
			targets: {
				create: [
					{ period: P_OVERDUE, plannedPercentage: "10.00" },
					{ period: P_APPROVED, plannedPercentage: "30.00" },
					{ period: P_CURRENT, plannedPercentage: "60.00" },
					{ period: P_FUTURE, plannedPercentage: "90.00" },
				],
			},
		},
		select: { id: true },
	});
	projectId = project.id;

	const archived = await prisma.project.create({
		data: {
			name: `${PREFIX} archived`,
			location: "Brgy. Sambat",
			budget: "500000.00",
			contractor: "South Luzon Water",
			startDate: new Date(`${P_APPROVED}-01T00:00:00.000Z`),
			targetCompletionDate: new Date(`${P_CURRENT}-28T00:00:00.000Z`),
			status: "ARCHIVED",
			createdById: admin.id,
			targets: { create: [{ period: P_APPROVED, plannedPercentage: "50.00" }] },
		},
		select: { id: true },
	});
	archivedProjectId = archived.id;
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

describe("drafts are private to the organisation that wrote them", () => {
	it("SLW saves a draft, with its audit row, in one transaction", async () => {
		actAs(slw);

		await expect(saveReport({ ok: false }, form())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		const draft = await prisma.progressReport.findFirstOrThrow({
			where: { projectId, period: P_APPROVED },
			select: {
				id: true,
				status: true,
				submittedAt: true,
				submittedById: true,
				actualPercentage: true,
			},
		});
		slwDraftId = draft.id;

		expect(draft.status).toBe("DRAFT");
		expect(draft.submittedAt).toBeNull();
		expect(draft.submittedById).toBe(slw.id);
		expect(draft.actualPercentage.toString()).toBe("28");

		const logs = await prisma.activityLog.findMany({
			where: { entityType: "ProgressReport", entityId: draft.id },
		});
		expect(logs).toHaveLength(1);
		expect(logs[0].action).toBe("REPORT_DRAFTED");
		expect(logs[0].orgId).toBe(slw.orgId);
	});

	it("neither the GM nor a TWD_VIEWER can read an SLW draft", async () => {
		actAs(gm);
		await expect(getReport(slwDraftId)).resolves.toBeNull();

		actAs(viewer);
		await expect(getReport(slwDraftId)).resolves.toBeNull();
	});

	it("an ADMIN encode-on-behalf draft is invisible to SLW, and SLW cannot edit it", async () => {
		actAs(admin);
		await expect(
			saveReport({ ok: false }, form({ period: P_CURRENT })),
		).rejects.toThrow("NEXT_REDIRECT");

		const draft = await prisma.progressReport.findFirstOrThrow({
			where: { projectId, period: P_CURRENT },
			select: { id: true, submittedById: true },
		});
		adminDraftId = draft.id;
		expect(draft.submittedById).toBe(admin.id);

		actAs(slw);
		await expect(getReport(adminDraftId)).resolves.toBeNull();

		const attempt = await saveReport(
			{ ok: false },
			form({ reportId: adminDraftId, period: P_CURRENT }),
		);
		expect(attempt.ok).toBe(false);
		expect(attempt.formError).toContain("not yours");

		const unchanged = await prisma.progressReport.findUniqueOrThrow({
			where: { id: adminDraftId },
			select: { submittedById: true },
		});
		expect(unchanged.submittedById).toBe(admin.id);
	});
});

describe("submitting", () => {
	it("locks the report against further SLW edits and becomes visible to TWD", async () => {
		actAs(slw);

		await expect(
			saveReport(
				{ ok: false },
				form({ reportId: slwDraftId, intent: "submit", actualPercentage: "28.00" }),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		const submitted = await prisma.progressReport.findUniqueOrThrow({
			where: { id: slwDraftId },
			select: { status: true, submittedAt: true, workAccomplished: true },
		});
		expect(submitted.status).toBe("SUBMITTED");
		expect(submitted.submittedAt).not.toBeNull();

		const logs = await prisma.activityLog.findMany({
			where: {
				entityType: "ProgressReport",
				entityId: slwDraftId,
				action: "REPORT_SUBMITTED",
			},
		});
		expect(logs).toHaveLength(1);

		// The submitter can no longer change it.
		const attempt = await saveReport(
			{ ok: false },
			form({
				reportId: slwDraftId,
				workAccomplished: "Rewriting after submission",
			}),
		);
		expect(attempt.ok).toBe(false);
		expect(attempt.formError).toContain("already been submitted");

		const after = await prisma.progressReport.findUniqueOrThrow({
			where: { id: slwDraftId },
			select: { workAccomplished: true },
		});
		expect(after.workAccomplished).toBe(submitted.workAccomplished);

		// And the reviewer can now read it — but a viewer still cannot: a
		// submission is not yet TWD's record (scope corrected in module 3).
		actAs(gm);
		await expect(getReport(slwDraftId)).resolves.not.toBeNull();
		actAs(viewer);
		await expect(getReport(slwDraftId)).resolves.toBeNull();
	});

	it("rejects a second report for the same project and period", async () => {
		actAs(slw);

		const result = await saveReport({ ok: false }, form({ period: P_APPROVED }));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already exists");
		expect(
			await prisma.progressReport.count({
				where: { projectId, period: P_APPROVED },
			}),
		).toBe(1);
	});

	it("refuses to file against an archived project", async () => {
		actAs(slw);

		const result = await saveReport(
			{ ok: false },
			form({ projectId: archivedProjectId }),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("archived");
		expect(
			await prisma.progressReport.count({
				where: { projectId: archivedProjectId },
			}),
		).toBe(0);
	});
});

describe("accomplishment cannot go backwards silently", () => {
	it("rejects a lower figure than the last approved period, and accepts a declared correction", async () => {
		// Module 3 does the approving; here the state is set directly.
		await prisma.progressReport.update({
			where: { id: slwDraftId },
			data: { status: "APPROVED", actualPercentage: "28.00" },
		});
		await prisma.progressReport.delete({ where: { id: adminDraftId } });
		await prisma.activityLog.deleteMany({ where: { entityId: adminDraftId } });

		actAs(slw);

		const rejected = await saveReport(
			{ ok: false },
			form({ period: P_CURRENT, intent: "submit", actualPercentage: "20.00" }),
		);
		expect(rejected.ok).toBe(false);
		expect(rejected.fieldErrors?.actualPercentage?.[0]).toContain("lower than");
		expect(
			await prisma.progressReport.count({ where: { projectId, period: P_CURRENT } }),
		).toBe(0);

		await expect(
			saveReport(
				{ ok: false },
				form({
					period: P_CURRENT,
					intent: "submit",
					actualPercentage: "20.00",
					isCorrection: "on",
					correctionReason: "July was over-reported; joint survey corrected it.",
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		const corrected = await prisma.progressReport.findFirstOrThrow({
			where: { projectId, period: P_CURRENT },
			select: { status: true, isCorrection: true, correctionReason: true },
		});
		expect(corrected.status).toBe("SUBMITTED");
		expect(corrected.isCorrection).toBe(true);
		expect(corrected.correctionReason).toContain("over-reported");
	});
});

describe("the inbox", () => {
	it("surfaces a returned report with the GM's comment", async () => {
		const returned = await prisma.progressReport.findFirstOrThrow({
			where: { projectId, period: P_CURRENT },
			select: { id: true },
		});
		// Module 3 writes these; here the state is set directly.
		await prisma.progressReport.update({
			where: { id: returned.id },
			data: { status: "RETURNED" },
		});
		await prisma.reviewAction.create({
			data: {
				reportId: returned.id,
				action: "RETURN",
				comments: "Attach the survey sheet and restate the corrected figure.",
				actedById: gm.id,
			},
		});

		actAs(slw);
		const inbox = await getReportInbox();

		const entry = inbox.returned.find((item) => item.report.id === returned.id);
		expect(entry).toBeDefined();
		expect(entry?.report.returnComment?.comment).toContain("survey sheet");

		const row = inbox.rows.find((candidate) => candidate.project.id === projectId);
		expect(row).toBeDefined();
		// The oldest period elapsed with nothing filed against it.
		expect(row?.overduePeriods).toEqual([P_OVERDUE]);
		expect(row?.currentPeriod).toBe(P_CURRENT);
	});

	it("shows a TWD_VIEWER nothing that is not approved", async () => {
		actAs(admin);
		await expect(
			saveReport({ ok: false }, form({ period: P_FUTURE })),
		).rejects.toThrow("NEXT_REDIRECT");

		actAs(viewer);
		const inbox = await getReportInbox();
		const row = inbox.rows.find((candidate) => candidate.project.id === projectId);
		expect(
			row?.reports.every((report) => report.status === "APPROVED"),
		).toBe(true);
	});
});
