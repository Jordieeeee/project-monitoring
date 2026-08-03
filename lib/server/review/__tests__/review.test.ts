/**
 * Authorization, state transitions and comment rules for the GM review
 * (mocked Prisma).
 *
 * The live-database counterpart is `review.integration.test.ts`; this file
 * covers the rules, that one covers the queries and the transaction actually
 * running — including the concurrent-approval race, which cannot be observed
 * against a mock.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const TWD_ORG = "org-twd";
const SLW_ORG = "org-slw";

const USERS = {
	admin: { id: "u-admin", orgId: TWD_ORG, role: "ADMIN" },
	gm: { id: "u-gm", orgId: TWD_ORG, role: "GM" },
	viewer: { id: "u-viewer", orgId: TWD_ORG, role: "TWD_VIEWER" },
	slw: { id: "u-slw", orgId: SLW_ORG, role: "SLW_SUBMITTER" },
} as const;

const world = {
	report: null as { status: string } | null,
	/** Rows the conditional status update matches: 0 means another reviewer won. */
	claimed: 1,
};

const tx = {
	progressReport: {
		findUnique: vi.fn(async () =>
			world.report
				? {
						id: "report-1",
						projectId: "project-1",
						period: "2026-09",
						status: world.report.status,
						actualPercentage: "52.00",
						submittedById: USERS.slw.id,
					}
				: null,
		),
		updateMany: vi.fn(async () => ({ count: world.claimed })),
		update: vi.fn(async () => ({})),
	},
	reviewAction: { create: vi.fn(async () => ({})) },
	activityLog: { create: vi.fn(async () => ({})) },
};

const transaction = vi.fn(async (callback: (client: typeof tx) => unknown) =>
	callback(tx),
);
const getCurrentUser = vi.fn();

vi.mock("@/lib/auth", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/prisma", () => ({
	prisma: {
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

const { approveReport, returnReport } = await import("../actions");
const { parseReviewComment, reviewRejectionMessage, MAX_REVIEW_COMMENT } =
	await import("@/lib/review-rules");
const { reportScopeFor } = await import("@/lib/server/reports/lookups");

function signedInAs(user: (typeof USERS)[keyof typeof USERS]) {
	getCurrentUser.mockResolvedValue(user);
}

function commentForm(comment?: string): FormData {
	const formData = new FormData();
	if (comment !== undefined) formData.set("comments", comment);
	return formData;
}

beforeEach(() => {
	vi.clearAllMocks();
	world.report = { status: "SUBMITTED" };
	world.claimed = 1;
});

describe("only the General Manager decides", () => {
	it.each([
		["ADMIN", USERS.admin],
		["TWD_VIEWER", USERS.viewer],
		["SLW_SUBMITTER", USERS.slw],
	])("%s can neither approve nor return", async (_label, user) => {
		signedInAs(user);

		await expect(
			approveReport("report-1", { ok: false }, commentForm()),
		).rejects.toThrow("Forbidden");
		await expect(
			returnReport("report-1", { ok: false }, commentForm("Fix the figure.")),
		).rejects.toThrow("Forbidden");

		expect(transaction).not.toHaveBeenCalled();
		expect(tx.reviewAction.create).not.toHaveBeenCalled();
	});

	it("approves in one transaction, writing the review action and the audit row", async () => {
		signedInAs(USERS.gm);

		await expect(
			approveReport("report-1", { ok: false }, commentForm()),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(tx.progressReport.updateMany).toHaveBeenCalledWith({
			where: { id: "report-1", status: "SUBMITTED" },
			data: { status: "APPROVED" },
		});
		expect(tx.reviewAction.create).toHaveBeenCalledWith({
			data: {
				reportId: "report-1",
				action: "APPROVE",
				comments: null,
				actedById: USERS.gm.id,
			},
		});
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					entityType: "ProgressReport",
					entityId: "report-1",
					action: "REPORT_APPROVED",
					userId: USERS.gm.id,
					orgId: TWD_ORG,
					details: expect.objectContaining({
						status: { from: "SUBMITTED", to: "APPROVED" },
					}),
				}),
			}),
		);
	});

	it("returns with the comment stored on the review action", async () => {
		signedInAs(USERS.gm);

		await expect(
			returnReport(
				"report-1",
				{ ok: false },
				commentForm("  Restate the August figure.  "),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(tx.progressReport.updateMany).toHaveBeenCalledWith({
			where: { id: "report-1", status: "SUBMITTED" },
			data: { status: "RETURNED" },
		});
		expect(tx.reviewAction.create).toHaveBeenCalledWith({
			data: {
				reportId: "report-1",
				action: "RETURN",
				comments: "Restate the August figure.",
				actedById: USERS.gm.id,
			},
		});
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ action: "REPORT_RETURNED" }),
			}),
		);
	});
});

describe("a decision never edits the report", () => {
	it("changes status and nothing else", async () => {
		signedInAs(USERS.gm);

		await expect(
			approveReport("report-1", { ok: false }, commentForm("Accepted.")),
		).rejects.toThrow("NEXT_REDIRECT");

		// The only write to the report is the conditional status change.
		expect(tx.progressReport.update).not.toHaveBeenCalled();
		expect(tx.progressReport.updateMany).toHaveBeenCalledTimes(1);
		const [call] = tx.progressReport.updateMany.mock.calls as unknown as [
			{ data: Record<string, unknown> },
		][];
		expect(Object.keys(call[0].data)).toEqual(["status"]);
	});
});

describe("a return needs a reason", () => {
	it("rejects an empty comment server-side and writes nothing", async () => {
		signedInAs(USERS.gm);

		const blank = await returnReport("report-1", { ok: false }, commentForm("   "));
		expect(blank.ok).toBe(false);
		expect(blank.fieldErrors?.comments?.[0]).toContain("reason");

		const missing = await returnReport("report-1", { ok: false }, commentForm());
		expect(missing.ok).toBe(false);

		expect(transaction).not.toHaveBeenCalled();
		expect(tx.reviewAction.create).not.toHaveBeenCalled();
	});

	it("accepts an approval with no comment at all", () => {
		expect(parseReviewComment("", { required: false })).toEqual({
			ok: true,
			value: null,
		});
	});

	it("rejects a comment longer than the stored maximum", () => {
		const result = parseReviewComment("x".repeat(MAX_REVIEW_COMMENT + 1), {
			required: true,
		});
		expect(result.ok).toBe(false);
	});
});

describe("only a submitted report can be decided", () => {
	it.each([["DRAFT"], ["RETURNED"], ["APPROVED"]])(
		"refuses to approve or return a %s report",
		async (status) => {
			signedInAs(USERS.gm);
			world.report = { status };

			const approved = await approveReport(
				"report-1",
				{ ok: false },
				commentForm(),
			);
			const returned = await returnReport(
				"report-1",
				{ ok: false },
				commentForm("Fix it."),
			);

			expect(approved.ok).toBe(false);
			expect(returned.ok).toBe(false);
			expect(tx.progressReport.updateMany).not.toHaveBeenCalled();
			expect(tx.reviewAction.create).not.toHaveBeenCalled();
			expect(tx.activityLog.create).not.toHaveBeenCalled();
		},
	);

	it("refuses a report that no longer exists", async () => {
		signedInAs(USERS.gm);
		world.report = null;

		const result = await approveReport("gone", { ok: false }, commentForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("no longer exists");
		expect(tx.reviewAction.create).not.toHaveBeenCalled();
	});

	it("names the state machine's only two transitions", () => {
		expect(reviewRejectionMessage("SUBMITTED")).toBeNull();
		expect(reviewRejectionMessage("DRAFT")).toContain("not been submitted");
		expect(reviewRejectionMessage("RETURNED")).toContain("already been returned");
		expect(reviewRejectionMessage("APPROVED")).toContain("already been approved");
	});
});

describe("the double-decision guard", () => {
	it("records nothing when the conditional status update matches no row", async () => {
		signedInAs(USERS.gm);
		// The report still read as SUBMITTED, but another transaction committed
		// its decision before this one reached the update.
		world.claimed = 0;

		const result = await approveReport("report-1", { ok: false }, commentForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("decided a moment ago");
		expect(tx.reviewAction.create).not.toHaveBeenCalled();
		expect(tx.activityLog.create).not.toHaveBeenCalled();
	});

	it("makes the status the update's own condition, not a prior read", async () => {
		signedInAs(USERS.gm);

		await expect(
			approveReport("report-1", { ok: false }, commentForm()),
		).rejects.toThrow("NEXT_REDIRECT");

		// The status is part of the update's own WHERE, so a report decided
		// between the read and the write matches nothing instead of being
		// decided twice.
		expect(tx.progressReport.updateMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: "report-1", status: "SUBMITTED" },
			}),
		);
	});
});

describe("read scope, corrected in this module", () => {
	it("shows a TWD_VIEWER approved reports only — never a submission in progress", () => {
		expect(reportScopeFor(USERS.viewer)).toEqual({ status: "APPROVED" });
	});

	it("still hides drafts from the GM and shows everything else", () => {
		expect(reportScopeFor(USERS.gm)).toEqual({ status: { not: "DRAFT" } });
	});
});
