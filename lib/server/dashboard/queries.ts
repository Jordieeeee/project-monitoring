import "server-only";

import type { Prisma, ProjectStatus } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import {
	buildCurve,
	compareAttention,
	type CurvePoint,
	type CurveReport,
	summariseCurve,
	schedulePosition,
	type SchedulePosition,
} from "@/lib/monitoring";
import type { Period } from "@/lib/periods";
import { prisma } from "@/lib/prisma";
import { projectScopeFor } from "@/lib/server/projects/queries";
import { reportScopeFor } from "@/lib/server/reports/lookups";

/**
 * Reads for the monitoring dashboard.
 *
 * READ-ONLY BY DESIGN. This module contains no mutation and this feature has no
 * `actions.ts`: monitoring observes the record, it never changes it.
 *
 * THE DATA RULE. Every figure on every surface comes from an APPROVED report.
 * The GM's approval is what turns SLW's claim into TWD's record, so a DRAFT,
 * SUBMITTED or RETURNED report contributes nothing to a chart, a variance or a
 * rollup. Those statuses are read here only as workflow state — which period is
 * awaiting review, which is overdue — and the query that reads them selects no
 * figures at all, so an unapproved number cannot reach a screen even by
 * accident.
 *
 * INDEXES. The portfolio runs three reads: projects filtered on `status`
 * (`projects(status)`), approved reports for those projects
 * (`progress_reports(projectId, period)` for the `projectId IN (…)` scan, with
 * `status` as a filter — the composite index also delivers them in period
 * order, which is the order the curve wants), and baselines
 * (`project_targets(projectId, period)`, the existing unique index). No new
 * index is justified: the row counts here are a two-organisation programme —
 * tens of projects, at most `MAX_PERIODS_PER_PROJECT` rows each — and adding
 * `(projectId, status, period)` would be speculative tuning against a table
 * that fits in a page cache several times over. Revisit if the project count
 * reaches the hundreds.
 */

/** Approved periods whose `issues` text is surfaced on the drill-down. */
const RECENT_ISSUES = 6;

/**
 * Which reports a caller may read as WORKFLOW STATE — period, status, nothing
 * else.
 *
 * Every TWD role sees all of it: overdue and awaiting-review are TWD's process,
 * and `TWD_VIEWER` must be able to tell "nobody reported this" from "the GM has
 * not decided yet" without ever being shown the unapproved figure. Widening the
 * status scope here is safe precisely because the select carries no figures.
 *
 * SLW keeps its own read scope from module 2, so a TWD administrator's
 * unsubmitted encode-on-behalf draft stays invisible to them.
 */
function workflowScopeFor(user: {
	role: Parameters<typeof reportScopeFor>[0]["role"];
	orgId: string;
	org: { type: string };
}): Prisma.ProgressReportWhereInput {
	if (user.org.type === "TWD") return {};
	return reportScopeFor(user);
}

type ProjectRecord = {
	id: string;
	name: string;
	location: string;
	contractor: string;
	budget: Prisma.Decimal;
	status: ProjectStatus;
	startDate: Date;
	targetCompletionDate: Date;
	originalStartDate: Date | null;
	originalTargetCompletionDate: Date | null;
	targets: { period: string; plannedPercentage: Prisma.Decimal }[];
};

const PROJECT_SELECT = {
	id: true,
	name: true,
	location: true,
	contractor: true,
	budget: true,
	status: true,
	startDate: true,
	targetCompletionDate: true,
	originalStartDate: true,
	originalTargetCompletionDate: true,
	targets: {
		orderBy: { period: "asc" as const },
		select: { period: true, plannedPercentage: true },
	},
} satisfies Prisma.ProjectSelect;

/**
 * Curve inputs for a set of projects, in two reads.
 *
 * `Decimal` never becomes a `number` here: every percentage crosses this
 * boundary as `toString()` and is scaled to an exact integer inside
 * `lib/monitoring.ts`.
 */
async function loadCurves(
	projects: ProjectRecord[],
	user: Parameters<typeof workflowScopeFor>[0],
	today: Date,
): Promise<Map<string, CurvePoint[]>> {
	const projectIds = projects.map((project) => project.id);
	if (projectIds.length === 0) return new Map();

	const [approved, workflow] = await Promise.all([
		// The record: figures, and only from approved reports.
		prisma.progressReport.findMany({
			where: { projectId: { in: projectIds }, status: "APPROVED" },
			orderBy: [{ period: "asc" }, { revisionNo: "asc" }],
			select: {
				id: true,
				projectId: true,
				period: true,
				status: true,
				actualPercentage: true,
				revisionNo: true,
				issues: true,
			},
		}),
		// Process state only. No `actualPercentage`, no `issues`, no text.
		//
		// The one addition module 5.1 makes is `reviewActions.actedAt` for RETURN
		// decisions: a bare timestamp, so an unanswered correction can be aged.
		// Not `comments` — the reason TWD gave is the submitter's to read on the
		// report itself, not portfolio metadata.
		prisma.progressReport.findMany({
			where: {
				AND: [
					{
						projectId: { in: projectIds },
						status: { in: ["DRAFT", "SUBMITTED", "RETURNED"] },
					},
					workflowScopeFor(user),
				],
			},
			orderBy: [{ period: "asc" }, { revisionNo: "asc" }],
			select: {
				id: true,
				projectId: true,
				period: true,
				status: true,
				revisionNo: true,
				reviewActions: {
					where: { action: "RETURN" as const },
					orderBy: { actedAt: "desc" as const },
					take: 1,
					select: { actedAt: true },
				},
			},
		}),
	]);

	const byProject = new Map<string, Map<Period, CurveReport[]>>();
	const push = (projectId: string, period: Period, report: CurveReport) => {
		let periods = byProject.get(projectId);
		if (!periods) {
			periods = new Map();
			byProject.set(projectId, periods);
		}
		const existing = periods.get(period);
		if (existing) existing.push(report);
		else periods.set(period, [report]);
	};

	for (const row of approved) {
		push(row.projectId, row.period, {
			id: row.id,
			status: row.status,
			actual: row.actualPercentage.toString(),
			revisionNo: row.revisionNo,
			issues: row.issues,
			returnedAt: null,
		});
	}
	for (const row of workflow) {
		push(row.projectId, row.period, {
			id: row.id,
			status: row.status,
			actual: null,
			revisionNo: row.revisionNo,
			issues: null,
			returnedAt: row.reviewActions[0]?.actedAt ?? null,
		});
	}

	return new Map(
		projects.map((project) => [
			project.id,
			buildCurve({
				startDate: project.startDate,
				targetCompletionDate: project.targetCompletionDate,
				targets: new Map(
					project.targets.map((target) => [
						target.period,
						target.plannedPercentage.toString(),
					]),
				),
				reports: byProject.get(project.id) ?? new Map(),
				today,
			}),
		]),
	);
}

/**
 * Where the project stands against its schedule — twice when the dates were
 * revised, so the board can read "behind the original, on track against the
 * revised" from the same figure.
 */
function schedulesFor(
	project: ProjectRecord,
	actualScaled: number | null,
	today: Date,
): SchedulePosition[] {
	const revised = schedulePosition({
		which: "revised",
		startDate: project.startDate,
		targetCompletionDate: project.targetCompletionDate,
		actualScaled,
		today,
	});

	const wasRevised =
		project.originalStartDate !== null ||
		project.originalTargetCompletionDate !== null;
	if (!wasRevised) return [revised];

	return [
		revised,
		schedulePosition({
			which: "original",
			startDate: project.originalStartDate ?? project.startDate,
			targetCompletionDate:
				project.originalTargetCompletionDate ?? project.targetCompletionDate,
			actualScaled,
			today,
		}),
	];
}

function portfolioRow(
	project: ProjectRecord,
	curve: CurvePoint[],
	today: Date,
) {
	const summary = summariseCurve(curve);
	const schedules = schedulesFor(
		project,
		summary.latest?.actualScaled ?? null,
		today,
	);

	return {
		id: project.id,
		name: project.name,
		location: project.location,
		contractor: project.contractor,
		status: project.status,
		budget: project.budget.toString(),
		startDate: project.startDate,
		targetCompletionDate: project.targetCompletionDate,
		originalTargetCompletionDate: project.originalTargetCompletionDate,
		datesRevised:
			project.originalStartDate !== null ||
			project.originalTargetCompletionDate !== null,
		/** The latest approved period: the only period carrying a figure. */
		latestPeriod: summary.latest?.period ?? null,
		latestLabel: summary.latest?.label ?? null,
		actual: summary.latest?.actual ?? null,
		planned: summary.latest?.planned ?? null,
		variance: summary.variance,
		tier: summary.tier,
		approvedCount: summary.approvedCount,
		overdueCount: summary.overduePeriods.length,
		overduePeriods: summary.overduePeriods,
		pendingCount: summary.pendingPeriods.length,
		returnedCount: summary.returnedPeriods.length,
		returnedPeriods: summary.returnedPeriods,
		/** Days the longest unanswered correction has been outstanding. */
		returnAgeDays: summary.oldestReturn?.days ?? null,
		oldestReturnPeriod: summary.oldestReturn?.period ?? null,
		staleReturnCount: summary.staleReturnCount,
		endedSinceLastApproved: summary.endedSinceLastApproved,
		schedules,
	};
}

export type PortfolioRow = ReturnType<typeof portfolioRow>;
export type Portfolio = Awaited<ReturnType<typeof getPortfolio>>;
export type ProjectMonitoring = NonNullable<
	Awaited<ReturnType<typeof getProjectMonitoring>>
>;
export type MonitoringIndex = Awaited<ReturnType<typeof getMonitoringIndex>>;

/**
 * The TWD landing view: every project it monitors, worst first.
 *
 * TWD roles only. South Luzon Water gets an empty portfolio — not a filtered
 * one — because a portfolio rollup is TWD's internal read of its own programme;
 * SLW reaches its own projects through `getMonitoringIndex` instead.
 *
 * `awaitingReview` is the General Manager's queue count and nobody else's: it
 * is workflow metadata, kept apart from every performance figure so "3 pending"
 * can never be read as progress.
 */
export async function getPortfolio(
	options: { includeArchived?: boolean } = {},
) {
	const user = await getCurrentUser();
	const isTwd = user.org.type === "TWD";
	const today = new Date();

	if (!isTwd) {
		return {
			user,
			isTwd: false as const,
			includeArchived: false,
			rows: [] as PortfolioRow[],
			summary: null,
			awaitingReview: null as number | null,
		};
	}

	const includeArchived = options.includeArchived === true;
	const projects = await prisma.project.findMany({
		where: {
			AND: [
				projectScopeFor(user.role),
				includeArchived ? {} : { status: { not: "ARCHIVED" } },
			],
		},
		orderBy: { targetCompletionDate: "asc" },
		select: PROJECT_SELECT,
	});

	const curves = await loadCurves(projects, user, today);
	const rows = projects
		.map((project) => portfolioRow(project, curves.get(project.id) ?? [], today))
		.sort((a, b) =>
			compareAttention(
				{
					tier: a.tier,
					overdueCount: a.overdueCount,
					returnAgeDays: a.returnAgeDays,
					varianceScaled: a.variance?.scaled ?? null,
					endedSinceLastApproved: a.endedSinceLastApproved,
					targetCompletionDate: a.targetCompletionDate,
					name: a.name,
				},
				{
					tier: b.tier,
					overdueCount: b.overdueCount,
					returnAgeDays: b.returnAgeDays,
					varianceScaled: b.variance?.scaled ?? null,
					endedSinceLastApproved: b.endedSinceLastApproved,
					targetCompletionDate: b.targetCompletionDate,
					name: b.name,
				},
			),
		);

	const active = rows.filter((row) => row.status !== "ARCHIVED");
	const awaitingReview =
		user.role === "GM"
			? await prisma.progressReport.count({ where: { status: "SUBMITTED" } })
			: null;

	return {
		user,
		isTwd: true as const,
		includeArchived,
		rows,
		summary: {
			total: active.length,
			/** Performance: derived from approved figures only. */
			behind: active.filter((row) => (row.variance?.scaled ?? 0) < 0).length,
			onPlan: active.filter((row) => (row.variance?.scaled ?? -1) >= 0).length,
			noRecord: active.filter((row) => row.approvedCount === 0).length,
			/** Process: never mixed into the figures above. */
			projectsOverdue: active.filter((row) => row.overdueCount > 0).length,
			overduePeriods: active.reduce((sum, row) => sum + row.overdueCount, 0),
			/**
			 * Corrections TWD asked for and has not received back. Counted apart
			 * from overdue because the two are different failures: one is a period
			 * nobody reported, the other is a period TWD reported ON and was
			 * ignored.
			 */
			projectsAwaitingResubmission: active.filter((row) => row.returnedCount > 0)
				.length,
			returnedPeriods: active.reduce((sum, row) => sum + row.returnedCount, 0),
			/** The longest any correction has gone unanswered, across the portfolio. */
			oldestReturnDays: active.reduce<number | null>(
				(worst, row) =>
					row.returnAgeDays === null
						? worst
						: Math.max(worst ?? 0, row.returnAgeDays),
				null,
			),
			archived: rows.length - active.length,
		},
		awaitingReview,
	};
}

/**
 * The entry point for South Luzon Water: their in-scope projects, with their
 * own reporting obligation against each.
 *
 * No variance, no TWD rollup, no comparison between projects — the drill-down
 * is where SLW reads its own trajectory. Overdue counts are theirs by
 * definition: it is their submission that is missing.
 */
export async function getMonitoringIndex() {
	const user = await getCurrentUser();
	const today = new Date();

	const projects = await prisma.project.findMany({
		where: {
			AND: [projectScopeFor(user.role), { status: { not: "ARCHIVED" } }],
		},
		orderBy: { targetCompletionDate: "asc" },
		select: PROJECT_SELECT,
	});

	const curves = await loadCurves(projects, user, today);

	const rows = projects.map((project) => {
		const summary = summariseCurve(curves.get(project.id) ?? []);
		return {
			id: project.id,
			name: project.name,
			location: project.location,
			status: project.status,
			targetCompletionDate: project.targetCompletionDate,
			latestLabel: summary.latest?.label ?? null,
			approvedCount: summary.approvedCount,
			overdueCount: summary.overduePeriods.length,
			pendingCount: summary.pendingPeriods.length,
			returnedCount: summary.returnedPeriods.length,
			/** Their own outstanding obligation, aged — this is SLW's to clear. */
			returnAgeDays: summary.oldestReturn?.days ?? null,
		};
	});

	return { user, rows };
}

/**
 * One project's monitoring record: the curve, the period table under it, the
 * schedule position and the issues SLW reported.
 *
 * Scope is the registry's own scope — an SLW user cannot open an archived
 * project, and an id outside scope is indistinguishable from one that does not
 * exist. Every figure here is an approved figure.
 */
export async function getProjectMonitoring(projectId: string) {
	const user = await getCurrentUser();
	const today = new Date();

	const project = await prisma.project.findFirst({
		where: { AND: [{ id: projectId }, projectScopeFor(user.role)] },
		select: PROJECT_SELECT,
	});
	if (!project) return null;

	const curves = await loadCurves([project], user, today);
	const curve = curves.get(project.id) ?? [];
	const summary = summariseCurve(curve);
	const schedules = schedulesFor(project, summary.latest?.actualScaled ?? null, today);

	/** Reported problems, newest first, without opening a single report. */
	const issues = curve
		.filter((point) => point.state === "APPROVED" && point.issues?.trim())
		.slice(-RECENT_ISSUES)
		.reverse()
		.map((point) => ({
			period: point.period,
			label: point.label,
			reportId: point.reportId,
			text: (point.issues as string).trim(),
		}));

	return {
		user,
		project: {
			id: project.id,
			name: project.name,
			location: project.location,
			contractor: project.contractor,
			budget: project.budget.toString(),
			status: project.status,
			startDate: project.startDate,
			targetCompletionDate: project.targetCompletionDate,
			originalStartDate: project.originalStartDate,
			originalTargetCompletionDate: project.originalTargetCompletionDate,
			datesRevised:
				project.originalStartDate !== null ||
				project.originalTargetCompletionDate !== null,
		},
		curve,
		summary,
		schedules,
		issues,
		hasBaseline: project.targets.length > 0,
		/** TWD reads the record; SLW reads its own trajectory in the same shape. */
		isTwd: user.org.type === "TWD",
	};
}
