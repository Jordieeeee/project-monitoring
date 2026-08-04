import "server-only";

import type {
	Prisma,
	PrismaClient,
	ProjectStatus,
	ReportStatus,
	UserRole,
} from "@prisma/client";

/**
 * Shared read helpers for the reports feature.
 *
 * These are NOT entry points: nothing in `app/` may call them. They take a
 * Prisma client so callers can run them inside a transaction, and they carry no
 * authorization check — the exported functions in `queries.ts` / `actions.ts`
 * do that before calling in.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Read scope by role, applied in the `where` clause of every report read AND of
 * every write lookup — an edit target the caller cannot read is an edit target
 * they cannot touch.
 *
 * SLW_SUBMITTER — reports on projects they can see (not ARCHIVED), and drafts
 *   only when their own organisation wrote them. A TWD administrator's
 *   unsubmitted encode-on-behalf draft is invisible to SLW, and SLW drafts are
 *   invisible to TWD.
 * GM            — everything except drafts.
 * TWD_VIEWER    — APPROVED only. Corrected in module 3: this role previously
 *   also saw SUBMITTED reports, which exposed figures TWD had not yet accepted
 *   as if they were record. A viewer reads the official record, and a report is
 *   only record once the General Manager approves it.
 * ADMIN         — everything: they administer the registry and encode on SLW's
 *   behalf when SLW cannot.
 */
export function reportScopeFor(user: {
	role: UserRole;
	orgId: string;
}): Prisma.ProgressReportWhereInput {
	switch (user.role) {
		case "SLW_SUBMITTER":
			return {
				project: { status: { not: "ARCHIVED" } },
				OR: [
					{ status: { not: "DRAFT" } },
					{ submittedBy: { orgId: user.orgId } },
				],
			};
		case "GM":
			return { status: { not: "DRAFT" } };
		case "TWD_VIEWER":
			return { status: "APPROVED" };
		case "ADMIN":
			return {};
	}
}

/**
 * May this caller still change this report?
 *
 * THE one definition. `getReport().canEdit` and every attachment read and write
 * call it, so the evidence set locks at exactly the moment the figures do:
 * a report is the submitting side's only while it is DRAFT or RETURNED, and an
 * archived project is closed to everyone.
 *
 * `ADMIN` passes the ownership test because encode-on-behalf is theirs
 * (CLAUDE.md §7.6) — they act as themselves, never as SLW. `GM` and
 * `TWD_VIEWER` never pass: reviewing is not editing.
 */
export function canEditReport(
	user: { id: string; role: UserRole; orgId: string },
	report: {
		status: ReportStatus;
		project: { status: ProjectStatus };
		submittedBy: { orgId: string };
	},
): boolean {
	if (user.role !== "SLW_SUBMITTER" && user.role !== "ADMIN") return false;
	if (report.status !== "DRAFT" && report.status !== "RETURNED") return false;
	if (report.project.status === "ARCHIVED") return false;
	return user.role === "ADMIN" || report.submittedBy.orgId === user.orgId;
}

/**
 * Why the caller cannot change this report, in one sentence they can act on.
 * Null when they can. Locked states must explain themselves, not just refuse.
 */
export function editLockReason(
	user: { id: string; role: UserRole; orgId: string },
	report: {
		status: ReportStatus;
		project: { status: ProjectStatus };
		submittedBy: { orgId: string };
	},
): string | null {
	if (canEditReport(user, report)) return null;

	switch (report.status) {
		case "SUBMITTED":
			return "This report is with Tanauan Water District for review. Nothing on it can change until they decide.";
		case "APPROVED":
			return "This report is approved. Approved reports and the evidence behind them are part of TWD's permanent record and are never changed.";
		default:
			break;
	}
	if (report.project.status === "ARCHIVED") {
		return "This project has been archived, so its reports are closed to further changes.";
	}
	if (user.role === "GM" || user.role === "TWD_VIEWER") {
		return "Your account reads the record. Reports are filed by South Luzon Water, or by an administrator on their behalf.";
	}
	return "This report belongs to another organisation.";
}

/**
 * Highest-period APPROVED report before `period` for this project. The figure a
 * new report must not silently fall below.
 */
export async function findPreviousApproved(
	db: Db,
	projectId: string,
	period: string,
): Promise<{ period: string; value: string } | null> {
	const approved = await db.progressReport.findFirst({
		where: { projectId, status: "APPROVED", period: { lt: period } },
		orderBy: { period: "desc" },
		select: { period: true, actualPercentage: true },
	});

	return approved
		? { period: approved.period, value: approved.actualPercentage.toString() }
		: null;
}

/** The baseline figure for one project period, or null when none is set. */
export async function findPlanned(
	db: Db,
	projectId: string,
	period: string,
): Promise<string | null> {
	const target = await db.projectTarget.findUnique({
		where: { projectId_period: { projectId, period } },
		select: { plannedPercentage: true },
	});
	return target ? target.plannedPercentage.toString() : null;
}
