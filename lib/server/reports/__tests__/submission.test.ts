/**
 * Validation and state transitions for report submission (mocked Prisma).
 *
 * The live-database counterpart is `submission.integration.test.ts`; this file
 * covers the rules, that one covers the queries actually running.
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

type Existing = {
	id: string;
	projectId: string;
	period: string;
	status: string;
	submittedBy: { orgId: string };
} | null;

const world = {
	existing: null as Existing,
	/** A report already filed for this project and period, whoever filed it. */
	clash: null as { status: string; submittedBy?: { orgId: string } } | null,
	previousApproved: null as { period: string; actualPercentage: string } | null,
	projectStatus: "ONGOING" as string | null,
	hasTarget: true,
};

/** One findFirst mock, dispatching on the shape of the `where` it is given. */
const reportFindFirst = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
	if (Array.isArray(where.AND)) return world.existing; // edit target, scoped
	if (where.status === "APPROVED") return world.previousApproved; // backwards check
	// Duplicate project+period. `startReport` also reads the filing organisation
	// and the project's status off this row to decide whether it may be resumed.
	return world.clash
		? {
				id: "clash-1",
				project: { status: world.projectStatus ?? "ONGOING" },
				submittedBy: { orgId: SLW_ORG },
				...world.clash,
			}
		: null;
});

const tx = {
	progressReport: {
		findFirst: reportFindFirst,
		create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({
			id: "new-report",
		})),
		update: vi.fn(async () => ({})),
	},
	project: {
		findUnique: vi.fn(async () =>
			world.projectStatus === null
				? null
				: { id: "project-1", status: world.projectStatus },
		),
	},
	projectTarget: {
		findUnique: vi.fn(async () =>
			world.hasTarget ? { period: "2026-09" } : null,
		),
	},
	activityLog: {
		create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})),
	},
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

const { saveReport, startReport } = await import("../actions");
const { reportScopeFor } = await import("../lookups");
const { parseReportForm, checkAgainstPreviousApproved } = await import(
	"../schema"
);

function signedInAs(user: (typeof USERS)[keyof typeof USERS]) {
	getCurrentUser.mockResolvedValue(user);
}

function reportForm(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("intent", "submit");
	formData.set("reportId", "");
	formData.set("projectId", "project-1");
	formData.set("period", "2026-09");
	formData.set("actualPercentage", "45.00");
	formData.set("workAccomplished", "Laid 420 m of 300mm HDPE.");
	formData.set("issues", "");
	formData.set("remarks", "");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
}

beforeEach(() => {
	vi.clearAllMocks();
	world.existing = null;
	world.clash = null;
	world.previousApproved = null;
	world.projectStatus = "ONGOING";
	world.hasTarget = true;
});

describe("only the submitting side may write", () => {
	it.each([
		["GM", USERS.gm],
		["TWD_VIEWER", USERS.viewer],
	])("%s cannot create, edit or submit a report", async (_label, user) => {
		signedInAs(user);

		await expect(saveReport({ ok: false }, reportForm())).rejects.toThrow(
			"Forbidden",
		);
		await expect(
			saveReport({ ok: false }, reportForm({ intent: "draft" })),
		).rejects.toThrow("Forbidden");
		await expect(
			saveReport({ ok: false }, reportForm({ reportId: "report-1" })),
		).rejects.toThrow("Forbidden");

		expect(transaction).not.toHaveBeenCalled();
	});

	it("lets SLW submit, writing the report and its audit row in one transaction", async () => {
		signedInAs(USERS.slw);

		await expect(saveReport({ ok: false }, reportForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(tx.progressReport.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					status: "SUBMITTED",
					submittedById: USERS.slw.id,
				}),
			}),
		);
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					entityType: "ProgressReport",
					action: "REPORT_SUBMITTED",
					userId: USERS.slw.id,
					orgId: SLW_ORG,
				}),
			}),
		);
	});

	it("records an ADMIN encode-on-behalf against the administrator, never an SLW account", async () => {
		signedInAs(USERS.admin);

		await expect(saveReport({ ok: false }, reportForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		expect(tx.progressReport.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ submittedById: USERS.admin.id }),
			}),
		);
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					userId: USERS.admin.id,
					orgId: TWD_ORG,
					details: expect.objectContaining({ encodedOnBehalf: true }),
				}),
			}),
		);
	});
});

describe("a submitted report is closed to the submitter", () => {
	it.each([["SUBMITTED"], ["APPROVED"]])(
		"refuses to edit a %s report",
		async (status) => {
			signedInAs(USERS.slw);
			world.existing = {
				id: "report-1",
				projectId: "project-1",
				period: "2026-09",
				status,
				submittedBy: { orgId: SLW_ORG },
			};

			const result = await saveReport(
				{ ok: false },
				reportForm({ reportId: "report-1", intent: "draft" }),
			);

			expect(result.ok).toBe(false);
			expect(result.formError).toContain("already been submitted");
			expect(tx.progressReport.update).not.toHaveBeenCalled();
		},
	);

	it("resubmits a RETURNED report on the same row", async () => {
		signedInAs(USERS.slw);
		world.existing = {
			id: "report-1",
			projectId: "project-1",
			period: "2026-09",
			status: "RETURNED",
			submittedBy: { orgId: SLW_ORG },
		};

		await expect(
			saveReport({ ok: false }, reportForm({ reportId: "report-1" })),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(tx.progressReport.update).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { id: "report-1" },
				data: expect.objectContaining({ status: "SUBMITTED" }),
			}),
		);
		expect(tx.progressReport.create).not.toHaveBeenCalled();
		expect(tx.activityLog.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ action: "REPORT_RESUBMITTED" }),
			}),
		);
	});

	it("refuses an edit target the caller cannot read", async () => {
		signedInAs(USERS.slw);
		world.existing = null; // scoped lookup found nothing

		const result = await saveReport(
			{ ok: false },
			reportForm({ reportId: "someone-elses-draft" }),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("not yours");
		expect(tx.progressReport.update).not.toHaveBeenCalled();
	});
});

describe("data rules", () => {
	it("rejects a duplicate project and period cleanly", async () => {
		signedInAs(USERS.slw);
		world.clash = { status: "DRAFT" };

		const result = await saveReport({ ok: false }, reportForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already exists");
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("refuses to file against an archived project", async () => {
		signedInAs(USERS.slw);
		world.projectStatus = "ARCHIVED";

		const result = await saveReport({ ok: false }, reportForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("archived");
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("refuses a period with no planned baseline row", async () => {
		signedInAs(USERS.slw);
		world.hasTarget = false;

		const result = await saveReport({ ok: false }, reportForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("planned baseline");
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("rejects a figure below the last approved period without a correction", async () => {
		signedInAs(USERS.slw);
		world.previousApproved = { period: "2026-08", actualPercentage: "60.00" };

		const result = await saveReport(
			{ ok: false },
			reportForm({ actualPercentage: "45.00" }),
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.actualPercentage?.[0]).toContain("lower than");
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("accepts the same figure when it is declared a correction", async () => {
		signedInAs(USERS.slw);
		world.previousApproved = { period: "2026-08", actualPercentage: "60.00" };

		await expect(
			saveReport(
				{ ok: false },
				reportForm({
					actualPercentage: "45.00",
					isCorrection: "on",
					correctionReason: "August was over-reported; survey corrected it.",
				}),
			),
		).rejects.toThrow("NEXT_REDIRECT");

		expect(tx.progressReport.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({
					isCorrection: true,
					correctionReason: "August was over-reported; survey corrected it.",
				}),
			}),
		);
	});

	it("requires a reason when a correction is declared", async () => {
		signedInAs(USERS.slw);

		const result = await saveReport(
			{ ok: false },
			reportForm({ isCorrection: "on", correctionReason: "  " }),
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.correctionReason?.[0]).toContain("State why");
	});

	it("does not apply the backwards rule to a draft", async () => {
		signedInAs(USERS.slw);
		world.previousApproved = { period: "2026-08", actualPercentage: "60.00" };

		await expect(
			saveReport(
				{ ok: false },
				reportForm({ intent: "draft", actualPercentage: "45.00" }),
			),
		).rejects.toThrow("NEXT_REDIRECT"); // new drafts redirect to their edit URL

		expect(tx.progressReport.create).toHaveBeenCalled();
	});
});

describe("field validation is generated from the definitions", () => {
	it("requires the required fields on submit but never on a draft", () => {
		const empty = new FormData();
		empty.set("actualPercentage", "");
		empty.set("workAccomplished", "");

		const draft = parseReportForm(empty, { enforceRequired: false });
		expect(draft.ok).toBe(true);

		const submit = parseReportForm(empty, { enforceRequired: true });
		expect(submit.ok).toBe(false);
		if (!submit.ok) {
			expect(submit.fieldErrors.actualPercentage?.[0]).toContain("required");
			expect(submit.fieldErrors.workAccomplished?.[0]).toContain("required");
		}
	});

	it.each([
		["101", "cannot be more than 100"],
		["12.345", "decimal places"],
		["abc", "number"],
	])("rejects %s for the primary metric", (value, expected) => {
		const formData = new FormData();
		formData.set("actualPercentage", value);
		formData.set("workAccomplished", "Something");

		const result = parseReportForm(formData, { enforceRequired: true });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.fieldErrors.actualPercentage?.[0]).toContain(expected);
		}
	});

	it("normalises the stored decimal", () => {
		const formData = new FormData();
		formData.set("actualPercentage", "45.5");
		formData.set("workAccomplished", "Something");

		const result = parseReportForm(formData, { enforceRequired: true });
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.data.values.actualPercentage).toBe("45.50");
	});

	it("compares against the previous approved figure exactly", () => {
		const previous = { period: "2026-08", value: "60.00" };
		expect(
			checkAgainstPreviousApproved({
				value: "60.00",
				previous,
				isCorrection: false,
			}),
		).toBeNull();
		expect(
			checkAgainstPreviousApproved({
				value: "59.99",
				previous,
				isCorrection: false,
			}),
		).toContain("lower than");
		expect(
			checkAgainstPreviousApproved({
				value: "59.99",
				previous,
				isCorrection: true,
			}),
		).toBeNull();
	});
});

describe("read scope", () => {
	// Corrected in module 3: a viewer reads TWD's official record, and a report
	// is only record once the General Manager has approved it.
	it("shows TWD_VIEWER approved reports only", () => {
		const scope = reportScopeFor(USERS.viewer);
		expect(scope).toEqual({ status: "APPROVED" });
	});

	it("hides drafts from the GM", () => {
		expect(reportScopeFor(USERS.gm)).toEqual({ status: { not: "DRAFT" } });
	});

	it("limits SLW to live projects and its own drafts", () => {
		expect(reportScopeFor(USERS.slw)).toEqual({
			project: { status: { not: "ARCHIVED" } },
			OR: [{ status: { not: "DRAFT" } }, { submittedBy: { orgId: SLW_ORG } }],
		});
	});
});

describe("starting a report before anything is typed", () => {
	/**
	 * Choosing a period persists the draft so the supporting files panel is
	 * usable immediately. These cover the rules; the live-database counterpart
	 * covers resuming and the unique constraint actually firing.
	 */
	function startForm(overrides: Record<string, string> = {}): FormData {
		const formData = new FormData();
		formData.set("projectId", "project-1");
		formData.set("period", "2026-09");
		for (const [key, value] of Object.entries(overrides)) {
			formData.set(key, value);
		}
		return formData;
	}

	it.each([
		["GM", USERS.gm],
		["TWD_VIEWER", USERS.viewer],
	])("refuses %s — reviewing is not filing", async (_role, user) => {
		signedInAs(user);

		await expect(startReport({ ok: false }, startForm())).rejects.toThrow(
			"Forbidden",
		);
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("creates a draft and its audit entry in one transaction, then redirects", async () => {
		signedInAs(USERS.slw);

		await expect(startReport({ ok: false }, startForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		expect(transaction).toHaveBeenCalledTimes(1);
		expect(tx.progressReport.create).toHaveBeenCalledTimes(1);
		expect(tx.activityLog.create).toHaveBeenCalledTimes(1);

		const created = tx.progressReport.create.mock.calls[0][0] as {
			data: {
				status: string;
				submittedById: string;
				submittedAt: Date | null;
				actualPercentage: string;
				workAccomplished: string;
				createdAt: Date;
				updatedAt: Date;
			};
		};
		expect(created.data.status).toBe("DRAFT");
		expect(created.data.submittedById).toBe(USERS.slw.id);
		expect(created.data.submittedAt).toBeNull();
		// The non-null decimal column forces a placeholder; the form hides it.
		expect(created.data.actualPercentage).toBe("0");
		expect(created.data.workAccomplished).toBe("");
		// One instant for both, so "never modified" is exact rather than a guess.
		expect(created.data.updatedAt.getTime()).toBe(created.data.createdAt.getTime());

		const logged = tx.activityLog.create.mock.calls[0][0] as {
			data: { action: string; userId: string; entityType: string };
		};
		expect(logged.data.action).toBe("REPORT_STARTED");
		expect(logged.data.entityType).toBe("ProgressReport");
		expect(logged.data.userId).toBe(USERS.slw.id);
	});

	it("records an administrator's start as encoded on behalf, never as SLW", async () => {
		signedInAs(USERS.admin);

		await expect(startReport({ ok: false }, startForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		const created = tx.progressReport.create.mock.calls[0][0] as {
			data: { submittedById: string };
		};
		expect(created.data.submittedById).toBe(USERS.admin.id);

		const logged = tx.activityLog.create.mock.calls[0][0] as {
			data: { orgId: string; details: { encodedOnBehalf: boolean } };
		};
		expect(logged.data.orgId).toBe(TWD_ORG);
		expect(logged.data.details.encodedOnBehalf).toBe(true);
	});

	it("resumes the caller's own draft instead of creating a second one", async () => {
		signedInAs(USERS.slw);
		world.clash = { status: "DRAFT", submittedBy: { orgId: SLW_ORG } };

		await expect(startReport({ ok: false }, startForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);

		// Resumed, not created: no new row and no second audit entry.
		expect(tx.progressReport.create).not.toHaveBeenCalled();
		expect(tx.activityLog.create).not.toHaveBeenCalled();
	});

	it("resumes a report TWD returned, so a correction reopens where it left off", async () => {
		signedInAs(USERS.slw);
		world.clash = { status: "RETURNED", submittedBy: { orgId: SLW_ORG } };

		await expect(startReport({ ok: false }, startForm())).rejects.toThrow(
			"NEXT_REDIRECT",
		);
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it.each([["SUBMITTED"], ["APPROVED"]])(
		"refuses a period already filed and locked (%s)",
		async (status) => {
			signedInAs(USERS.slw);
			world.clash = { status, submittedBy: { orgId: SLW_ORG } };

			const result = await startReport({ ok: false }, startForm());

			expect(result.ok).toBe(false);
			expect(result.formError).toContain("already exists");
			expect(tx.progressReport.create).not.toHaveBeenCalled();
		},
	);

	it("refuses a period held by another organisation's draft", async () => {
		signedInAs(USERS.slw);
		world.clash = { status: "DRAFT", submittedBy: { orgId: "org-other" } };

		const result = await startReport({ ok: false }, startForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already exists");
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("refuses an archived project and a period outside the baseline", async () => {
		signedInAs(USERS.slw);

		world.projectStatus = "ARCHIVED";
		const archived = await startReport({ ok: false }, startForm());
		expect(archived.ok).toBe(false);
		expect(archived.formError).toContain("archived");

		world.projectStatus = "ONGOING";
		world.hasTarget = false;
		const noTarget = await startReport({ ok: false }, startForm());
		expect(noTarget.ok).toBe(false);
		expect(noTarget.formError).toContain("planned baseline");

		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});

	it("refuses a malformed period without touching the database", async () => {
		signedInAs(USERS.slw);

		const result = await startReport({ ok: false }, startForm({ period: "nope" }));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("reporting period");
		expect(tx.project.findUnique).not.toHaveBeenCalled();
		expect(tx.progressReport.create).not.toHaveBeenCalled();
	});
});
