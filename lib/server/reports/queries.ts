import "server-only";

import type { Prisma, ReportStatus, UserRole } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { comparePeriods, periodOf } from "@/lib/periods";
import { prisma } from "@/lib/prisma";

import {
	findPlanned,
	findPreviousApproved,
	reportScopeFor,
} from "./lookups";

/** Roles allowed to draft and submit. ADMIN only via the encode-on-behalf path. */
export function canSubmitReports(role: UserRole): boolean {
	return role === "SLW_SUBMITTER" || role === "ADMIN";
}

/** A report is editable only while it is back with the submitting side. */
export function isEditableStatus(status: ReportStatus): boolean {
	return status === "DRAFT" || status === "RETURNED";
}

const REPORT_SELECT = {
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
	submittedAt: true,
	createdAt: true,
	updatedAt: true,
	submittedBy: {
		select: {
			id: true,
			name: true,
			role: true,
			orgId: true,
			org: { select: { name: true, type: true } },
		},
	},
	project: {
		select: { id: true, name: true, location: true, status: true },
	},
	reviewActions: {
		where: { action: "RETURN" as const },
		orderBy: { actedAt: "desc" as const },
		take: 1,
		select: {
			comments: true,
			actedAt: true,
			actedBy: { select: { name: true } },
		},
	},
} satisfies Prisma.ProgressReportSelect;

type RawReport = Prisma.ProgressReportGetPayload<{
	select: typeof REPORT_SELECT;
}>;

/** A report submitted by a TWD user was encoded on SLW's behalf. */
function decorate(report: RawReport) {
	const lastReturn = report.reviewActions[0];
	return {
		...report,
		encodedOnBehalf: report.submittedBy.org.type === "TWD",
		returnComment:
			report.status === "RETURNED" && lastReturn
				? {
						comment: lastReturn.comments ?? "",
						actedBy: lastReturn.actedBy.name,
						actedAt: lastReturn.actedAt,
					}
				: null,
	};
}

export type DecoratedReport = ReturnType<typeof decorate>;
export type ReportDetail = NonNullable<Awaited<ReturnType<typeof getReport>>>;
export type ReportInbox = Awaited<ReturnType<typeof getReportInbox>>;
export type InboxRow = ReportInbox["rows"][number];

/**
 * One report. Null when it does not exist OR is outside the caller's scope —
 * indistinguishable to the caller.
 */
export async function getReport(id: string) {
	const user = await getCurrentUser();

	const report = await prisma.progressReport.findFirst({
		where: { AND: [{ id }, reportScopeFor(user)] },
		select: REPORT_SELECT,
	});
	if (!report) return null;

	const [planned, previousApproved] = await Promise.all([
		findPlanned(prisma, report.projectId, report.period),
		findPreviousApproved(prisma, report.projectId, report.period),
	]);

	return {
		...decorate(report),
		user,
		planned,
		previousApproved,
		canEdit:
			isEditableStatus(report.status) &&
			canSubmitReports(user.role) &&
			report.project.status !== "ARCHIVED" &&
			(user.role === "ADMIN" || report.submittedBy.orgId === user.orgId),
	};
}

/**
 * The submitter's landing screen: every project they can report on, what the
 * current period needs, and which elapsed periods were never reported.
 * Returned reports come back separately — they are the only thing demanding
 * immediate action.
 */
export async function getReportInbox() {
	const user = await getCurrentUser();
	const scope = reportScopeFor(user);
	const today = periodOf(new Date());

	const projects = await prisma.project.findMany({
		where: { status: { not: "ARCHIVED" } },
		orderBy: [{ status: "asc" }, { targetCompletionDate: "asc" }],
		select: {
			id: true,
			name: true,
			location: true,
			status: true,
			targets: {
				orderBy: { period: "asc" },
				select: { period: true, plannedPercentage: true },
			},
			reports: {
				where: scope,
				orderBy: { period: "asc" },
				select: REPORT_SELECT,
			},
		},
	});

	const rows = projects.map((project) => {
		const reports = project.reports.map(decorate);
		const reportsByPeriod = new Map(
			reports.map((report) => [report.period, report]),
		);
		const periods = project.targets.map((target) => target.period);
		const elapsed = periods.filter(
			(period) => comparePeriods(period, today) <= 0,
		);
		const currentPeriod = elapsed.at(-1) ?? periods[0] ?? null;
		const currentTarget = project.targets.find(
			(target) => target.period === currentPeriod,
		);
		const submittedDates = reports
			.map((report) => report.submittedAt)
			.filter((date): date is Date => date !== null)
			.sort((a, b) => b.getTime() - a.getTime());

		return {
			project: {
				id: project.id,
				name: project.name,
				location: project.location,
				status: project.status,
			},
			reports,
			currentPeriod,
			plannedForCurrentPeriod: currentTarget
				? currentTarget.plannedPercentage.toString()
				: null,
			currentReport: currentPeriod
				? (reportsByPeriod.get(currentPeriod) ?? null)
				: null,
			/** Elapsed periods with nothing filed at all. */
			overduePeriods: periods.filter(
				(period) =>
					comparePeriods(period, today) < 0 && !reportsByPeriod.has(period),
			),
			/** Periods that have started and have no report yet, earliest first. */
			openPeriods: elapsed.filter((period) => !reportsByPeriod.has(period)),
			lastSubmittedAt: submittedDates[0] ?? null,
			/** True when the current period is still waiting for anything at all. */
			currentPeriodIsOpen: currentPeriod
				? !reportsByPeriod.has(currentPeriod)
				: false,
		};
	});

	const returned = rows.flatMap((row) =>
		row.reports
			.filter((report) => report.status === "RETURNED")
			.map((report) => ({ row, report })),
	);

	return { user, today, rows, returned };
}

/** Reports the caller can see for one project, newest period first. */
export async function listReportsForProject(projectId: string) {
	const user = await getCurrentUser();

	const reports = await prisma.progressReport.findMany({
		where: { AND: [{ projectId }, reportScopeFor(user)] },
		orderBy: { period: "desc" },
		select: REPORT_SELECT,
	});

	return reports.map(decorate);
}

/**
 * Everything the create screen needs before a report exists: which projects can
 * be reported on, which periods are still open, the baseline for the chosen
 * period, and the last approved figure the new one must not fall below.
 */
export async function getNewReportContext(options: {
	projectId?: string;
	period?: string;
}) {
	const user = await getCurrentUser();
	const today = periodOf(new Date());

	const projects = await prisma.project.findMany({
		where: { status: { not: "ARCHIVED" } },
		orderBy: { name: "asc" },
		select: {
			id: true,
			name: true,
			targets: {
				orderBy: { period: "asc" },
				select: { period: true, plannedPercentage: true },
			},
			// Every report, regardless of scope: a period already taken by another
			// organisation's draft is still taken, and saying so beats a unique
			// constraint error.
			reports: { select: { period: true } },
		},
	});

	const project = options.projectId
		? (projects.find((candidate) => candidate.id === options.projectId) ?? null)
		: null;

	const taken = new Set(project?.reports.map((report) => report.period));
	const openPeriods =
		project?.targets
			.filter((target) => !taken.has(target.period))
			.map((target) => ({
				period: target.period,
				planned: target.plannedPercentage.toString(),
				isFuture: comparePeriods(target.period, today) > 0,
			})) ?? [];

	const period =
		options.period && openPeriods.some((open) => open.period === options.period)
			? options.period
			: null;

	return {
		user,
		today,
		projects: projects.map((candidate) => ({
			id: candidate.id,
			name: candidate.name,
			openCount: candidate.targets.filter(
				(target) =>
					!candidate.reports.some((report) => report.period === target.period),
			).length,
		})),
		project: project ? { id: project.id, name: project.name } : null,
		openPeriods,
		period,
		planned: openPeriods.find((open) => open.period === period)?.planned ?? null,
		previousApproved:
			project && period
				? await findPreviousApproved(prisma, project.id, period)
				: null,
	};
}
