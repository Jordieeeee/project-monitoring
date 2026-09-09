import type { UserRole } from "@prisma/client";

/**
 * What each role may and may not do, in words, for the account screen.
 *
 * 🔴 THIS IS COPY, NOT POLICY, AND THE DISTINCTION IS LOAD-BEARING. Nothing
 * here gates anything: authorization is decided by `ROLE_ASSIGNMENT_MATRIX`
 * (`lib/user-provisioning/policy.ts`), by `assertRole`/`assertSameOrg` in every
 * server action, and by the scope helpers each feature owns. This module only
 * tells a person what the system will let them do, because the roles ARE the
 * authorization model and nobody currently gets told what theirs means.
 *
 * If these sentences ever disagree with the code, the code is right and these
 * are a bug. `lib/__tests__/entitlements.test.ts` pins the one statement that
 * is genuinely policy-derived — who may administer accounts — against
 * `canReadUserList`, so that line cannot drift silently.
 *
 * Written in the second person and in the present tense, because it is read by
 * the person it describes, and kept to what is verifiable in this product: no
 * promises about approvals, exports or notifications that do not exist yet.
 */
export type Entitlements = {
	/** One line summarising the role's place in the workflow. */
	summary: string;
	can: string[];
	cannot: string[];
};

export const ENTITLEMENTS: Record<UserRole, Entitlements> = {
	SLW_SUBMITTER: {
		summary:
			"You file South Luzon Water's progress with the District. Everything you submit is recorded against your name.",
		can: [
			"Start, edit and submit a progress report for a project's reporting period.",
			"Attach the supporting documents for a report while it is still open.",
			"Correct a report the General Manager has returned, and submit it again.",
		],
		cannot: [
			"Approve reports. Only the General Manager decides.",
			"Register projects or set the planned baseline they are measured against.",
			"See anything belonging to an organisation other than your own.",
			"Change a report once it has been approved — a correction is filed as a new revision.",
		],
	},
	GM: {
		summary:
			"You are the District's decision on every figure. A report is not a record until you approve it.",
		can: [
			"Approve a submitted report, or return it with the reason it cannot stand.",
			"See every project and every report, at every stage, in both organisations.",
			"Issue and manage accounts for the District and for South Luzon Water.",
		],
		cannot: [
			"Register projects or edit a planned baseline — that stays with an administrator.",
			"Edit or delete an approved report. The record is fixed once you approve it.",
			"Undo a decision. A reversal is a new report, not an edit to the old one.",
		],
	},
	ADMIN: {
		summary:
			"You set up what the District monitors and who may use this system. You do not decide the figures.",
		can: [
			"Register a project and set the planned percentage it should reach in each period.",
			"Issue and manage accounts for the District and for South Luzon Water.",
			"File a report on South Luzon Water's behalf when they cannot — your name is recorded as the filer, never theirs.",
		],
		cannot: [
			"Approve or return reports. Only the General Manager decides.",
			"Edit the planned baseline once a report exists against the project.",
			"Delete anything. Projects are archived and accounts are deactivated; nothing is removed.",
		],
	},
	TWD_VIEWER: {
		summary:
			"You read the District's record. What you see here is what has been approved.",
		can: [
			"Read approved reports and the monitoring dashboard.",
			"Open a project and see its planned baseline against what was approved.",
		],
		cannot: [
			"File, approve, return or edit anything.",
			"See a report before the General Manager has approved it. Until then it is a submission, not a record.",
		],
	},
};
