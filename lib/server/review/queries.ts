import "server-only";

import type { Prisma } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { primaryMetricDelta } from "@/lib/report-fields";
import { reportScopeFor } from "@/lib/server/reports/lookups";

/**
 * Reads for the General Manager's review of submitted progress reports.
 *
 * Only the GM reviews (CLAUDE.md §2, and the module 3 brief): approval is what
 * turns a submission into TWD's official record, so the queue and the decision
 * screen resolve to nothing for every other role rather than rendering a
 * surface they cannot act on. The read-only approved list is wider — it is the
 * record itself, and every TWD role may read the record.
 */

/** How many approved reports the review screen lists behind the queue. */
const RECENT_APPROVED = 15;

/** Prior approved periods shown as trajectory on the decision screen. */
const TRAJECTORY_PERIODS = 6;

const QUEUE_SELECT = {
	id: true,
	projectId: true,
	period: true,
	actualPercentage: true,
	status: true,
	isCorrection: true,
	submittedAt: true,
	updatedAt: true,
	project: { select: { id: true, name: true, location: true } },
	submittedBy: {
		select: {
			name: true,
			role: true,
			org: { select: { name: true, type: true } },
		},
	},
	reviewActions: {
		orderBy: { actedAt: "desc" as const },
		take: 1,
		select: {
			action: true,
			actedAt: true,
			actedBy: { select: { name: true } },
		},
	},
	_count: { select: { reviewActions: true } },
} satisfies Prisma.ProgressReportSelect;

type QueueRecord = Prisma.ProgressReportGetPayload<{
	select: typeof QUEUE_SELECT;
}>;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysSince(date: Date | null): number | null {
	if (!date) return null;
	return Math.max(0, Math.floor((Date.now() - date.getTime()) / MS_PER_DAY));
}

/**
 * One queue line. The variance is computed here, not on screen: the GM should
 * never be asked to subtract two figures to find out whether a project is
 * behind.
 */
function queueRow(report: QueueRecord, planned: string | null) {
	const actual = report.actualPercentage.toString();
	const lastAction = report.reviewActions[0] ?? null;

	return {
		id: report.id,
		projectId: report.projectId,
		projectName: report.project.name,
		location: report.project.location,
		period: report.period,
		status: report.status,
		actual,
		planned,
		variance: planned ? primaryMetricDelta(actual, planned) : null,
		submittedAt: report.submittedAt,
		daysWaiting: daysSince(report.submittedAt),
		submittedByName: report.submittedBy.name,
		submittedByOrg: report.submittedBy.org.name,
		/** A report filed by a TWD user was encoded on SLW's behalf. */
		encodedOnBehalf: report.submittedBy.org.type === "TWD",
		isCorrection: report.isCorrection,
		/** It has been through review before, so it was returned at least once. */
		isResubmission: report._count.reviewActions > 0,
		decidedBy: lastAction?.actedBy.name ?? null,
		decidedAt: lastAction?.actedAt ?? null,
	};
}

export type ReviewQueueRow = ReturnType<typeof queueRow>;
export type ReviewQueue = Awaited<ReturnType<typeof getReviewQueue>>;
export type ReportForReview = NonNullable<
	Awaited<ReturnType<typeof getReportForReview>>
>;
export type ReviewTrailEntry = Awaited<
	ReturnType<typeof getReviewTrail>
>[number];

/** Planned baseline for every (project, period) pair in a set of reports. */
async function plannedFor(
	reports: QueueRecord[],
): Promise<Map<string, string>> {
	const projectIds = [...new Set(reports.map((report) => report.projectId))];
	if (projectIds.length === 0) return new Map();

	const targets = await prisma.projectTarget.findMany({
		where: { projectId: { in: projectIds } },
		select: { projectId: true, period: true, plannedPercentage: true },
	});

	return new Map(
		targets.map((target) => [
			`${target.projectId}|${target.period}`,
			target.plannedPercentage.toString(),
		]),
	);
}

/**
 * The review screen's data: reports waiting for a decision, oldest submission
 * first — a queue is cleared, not browsed — plus the approved record behind it.
 *
 * `pending` is empty for every role but GM, and `approved` is empty for SLW:
 * scope is decided here, in the `where` clause, never by the page.
 */
export async function getReviewQueue() {
	const user = await getCurrentUser();
	const isReviewer = user.role === "GM";
	const isTwd = user.org.type === "TWD";

	const [pendingRecords, approvedRecords] = await Promise.all([
		isReviewer
			? prisma.progressReport.findMany({
					where: { status: "SUBMITTED" },
					orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
					select: QUEUE_SELECT,
				})
			: Promise.resolve([]),
		isTwd
			? prisma.progressReport.findMany({
					where: { status: "APPROVED" },
					orderBy: { updatedAt: "desc" },
					take: RECENT_APPROVED,
					select: QUEUE_SELECT,
				})
			: Promise.resolve([]),
	]);

	const planned = await plannedFor([...pendingRecords, ...approvedRecords]);
	const withPlanned = (report: QueueRecord) =>
		queueRow(report, planned.get(`${report.projectId}|${report.period}`) ?? null);

	return {
		user,
		isReviewer,
		isTwd,
		pending: pendingRecords.map(withPlanned),
		approved: approvedRecords.map(withPlanned),
	};
}

/**
 * Count for the navigation badge. A pending review is never invisible, but it
 * is only ever the GM's count — nobody else is shown a number they cannot act
 * on.
 */
export async function getReviewQueueCount(): Promise<number> {
	const user = await getCurrentUser();
	if (user.role !== "GM") return 0;
	return prisma.progressReport.count({ where: { status: "SUBMITTED" } });
}

const REVIEW_SELECT = {
	id: true,
	projectId: true,
	period: true,
	actualPercentage: true,
	workAccomplished: true,
	issues: true,
	remarks: true,
	status: true,
	isCorrection: true,
	correctionReason: true,
	revisionNo: true,
	submittedAt: true,
	createdAt: true,
	updatedAt: true,
	submittedBy: {
		select: {
			id: true,
			name: true,
			email: true,
			role: true,
			org: { select: { name: true, type: true } },
		},
	},
	project: {
		select: {
			id: true,
			name: true,
			location: true,
			contractor: true,
			budget: true,
			status: true,
			startDate: true,
			targetCompletionDate: true,
			originalTargetCompletionDate: true,
		},
	},
} satisfies Prisma.ProgressReportSelect;

/**
 * Everything the GM needs to decide one report, in one read.
 *
 * Null when the report does not exist, is not awaiting a decision, or the
 * caller is not the reviewer — indistinguishable to the caller. The page sends
 * a null to the read-only record instead of a dead end.
 */
export async function getReportForReview(id: string) {
	const user = await getCurrentUser();
	if (user.role !== "GM") return null;

	const report = await prisma.progressReport.findFirst({
		where: { id, status: "SUBMITTED" },
		select: REVIEW_SELECT,
	});
	if (!report) return null;

	const [targets, priorApproved, history] = await Promise.all([
		prisma.projectTarget.findMany({
			where: { projectId: report.projectId },
			select: { period: true, plannedPercentage: true },
		}),
		prisma.progressReport.findMany({
			where: {
				projectId: report.projectId,
				status: "APPROVED",
				period: { lt: report.period },
			},
			orderBy: { period: "desc" },
			take: TRAJECTORY_PERIODS,
			select: { id: true, period: true, actualPercentage: true },
		}),
		prisma.reviewAction.findMany({
			where: { reportId: id },
			orderBy: { actedAt: "asc" },
			select: {
				id: true,
				action: true,
				comments: true,
				actedAt: true,
				actedBy: { select: { name: true, role: true } },
			},
		}),
	]);

	const plannedBy = new Map(
		targets.map((target) => [
			target.period,
			target.plannedPercentage.toString(),
		]),
	);
	const planned = plannedBy.get(report.period) ?? null;
	const actual = report.actualPercentage.toString();

	/** Oldest first, with the period under review last: this is a trend line. */
	const trajectory = [
		...priorApproved.reverse().map((row) => {
			const rowActual = row.actualPercentage.toString();
			const rowPlanned = plannedBy.get(row.period) ?? null;
			return {
				id: row.id,
				period: row.period,
				actual: rowActual,
				planned: rowPlanned,
				variance: rowPlanned ? primaryMetricDelta(rowActual, rowPlanned) : null,
				isUnderReview: false,
			};
		}),
		{
			id: report.id,
			period: report.period,
			actual,
			planned,
			variance: planned ? primaryMetricDelta(actual, planned) : null,
			isUnderReview: true,
		},
	];

	const previousApproved = trajectory.at(-2) ?? null;

	return {
		user,
		report,
		actual,
		planned,
		variance: planned ? primaryMetricDelta(actual, planned) : null,
		trajectory,
		previousApproved,
		history,
		daysWaiting: daysSince(report.submittedAt),
		encodedOnBehalf: report.submittedBy.org.type === "TWD",
		isResubmission: history.length > 0,
	};
}

/**
 * The full review trail of one report — who returned it and why, who approved
 * it and when — for anyone already entitled to read the report itself. Scope is
 * the report's own scope: no trail is readable without its report.
 */
export async function getReviewTrail(reportId: string) {
	const user = await getCurrentUser();

	const report = await prisma.progressReport.findFirst({
		where: { AND: [{ id: reportId }, reportScopeFor(user)] },
		select: { id: true },
	});
	if (!report) return [];

	return prisma.reviewAction.findMany({
		where: { reportId },
		orderBy: { actedAt: "asc" },
		select: {
			id: true,
			action: true,
			comments: true,
			actedAt: true,
			actedBy: { select: { name: true, role: true } },
		},
	});
}
