import "server-only";

import type { Prisma, PrismaClient, UserRole } from "@prisma/client";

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
