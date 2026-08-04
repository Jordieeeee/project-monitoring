import "server-only";

import type { Prisma, ProjectStatus, UserRole } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { periodOf } from "@/lib/periods";
import { prisma } from "@/lib/prisma";

/**
 * Read scope by role, applied in the `where` clause of every project read.
 *
 * TWD (ADMIN, GM, TWD_VIEWER) sees the whole registry — it is their own
 * infrastructure programme.
 *
 * SLW_SUBMITTER sees only projects that are not ARCHIVED. `Project` has no
 * `orgId` (see CLAUDE.md §6): every registered project is TWD's, executed by
 * the JV partner, so the meaningful boundary is administrative lifecycle, not
 * ownership — SLW reports against live projects and never sees the archive.
 * Budget stays visible: it is public procurement information.
 *
 * Exported so the monitoring dashboard scopes against the same definition
 * rather than a second copy that could drift from it.
 */
export function projectScopeFor(role: UserRole): Prisma.ProjectWhereInput {
	if (role === "SLW_SUBMITTER") return { status: { not: "ARCHIVED" } };
	return {};
}

/** Statuses a role is allowed to filter by, used to keep the UI honest. */
export function visibleStatusesFor(role: UserRole): ProjectStatus[] {
	if (role === "SLW_SUBMITTER") return ["ONGOING", "COMPLETED"];
	return ["ONGOING", "COMPLETED", "ARCHIVED"];
}

export type ProjectListItem = Awaited<
	ReturnType<typeof listProjects>
>["projects"][number];
export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProject>>>;
export type ProjectHistoryEntry = Awaited<
	ReturnType<typeof getProjectHistory>
>[number];

/**
 * Registry list. `status` filters within the caller's scope; an out-of-scope
 * status simply yields nothing rather than widening the scope.
 */
export async function listProjects(options: { status?: string } = {}) {
	const user = await getCurrentUser();
	const scope = projectScopeFor(user.role);

	const requested = options.status;
	const statusFilter: Prisma.ProjectWhereInput =
		requested && requested !== "ALL"
			? { status: requested as ProjectStatus }
			: {};

	const projects = await prisma.project.findMany({
		where: { AND: [scope, statusFilter] },
		orderBy: [{ status: "asc" }, { targetCompletionDate: "asc" }],
		select: {
			id: true,
			name: true,
			location: true,
			contractor: true,
			budget: true,
			startDate: true,
			targetCompletionDate: true,
			originalTargetCompletionDate: true,
			status: true,
			_count: { select: { reports: true, targets: true } },
		},
	});

	return { user, projects };
}

/** Counts per status within the caller's scope, for the filter bar. */
export async function countProjectsByStatus() {
	const user = await getCurrentUser();
	const grouped = await prisma.project.groupBy({
		by: ["status"],
		where: projectScopeFor(user.role),
		_count: { _all: true },
	});

	const counts: Record<string, number> = { ALL: 0 };
	for (const status of visibleStatusesFor(user.role)) counts[status] = 0;
	for (const row of grouped) {
		counts[row.status] = row._count._all;
		counts.ALL += row._count._all;
	}
	return counts;
}

/**
 * One project with its baseline. Returns null when the id does not exist OR is
 * outside the caller's scope — the caller cannot tell the difference, and an
 * SLW user asking for an archived project gets nothing from the database.
 */
export async function getProject(id: string) {
	const user = await getCurrentUser();

	const project = await prisma.project.findFirst({
		where: { AND: [{ id }, projectScopeFor(user.role)] },
		select: {
			id: true,
			name: true,
			location: true,
			contractor: true,
			budget: true,
			startDate: true,
			targetCompletionDate: true,
			originalStartDate: true,
			originalTargetCompletionDate: true,
			status: true,
			createdAt: true,
			updatedAt: true,
			createdBy: { select: { name: true, email: true } },
			targets: {
				orderBy: { period: "asc" },
				select: { id: true, period: true, plannedPercentage: true },
			},
			_count: { select: { reports: true } },
		},
	});

	if (!project) return null;

	const hasReports = project._count.reports > 0;
	const isArchived = project.status === "ARCHIVED";
	const currentPeriod = periodOf(new Date());
	const plannedToDate =
		[...project.targets]
			.filter((target) => target.period <= currentPeriod)
			.at(-1) ?? null;

	return {
		...project,
		user,
		hasReports,
		/** Descriptive fields, budget and dates stay editable for an ADMIN. */
		canEditDetails: !isArchived,
		/** The comparison basis is frozen the moment actuals exist. */
		canEditBaseline: !isArchived && !hasReports,
		datesRevised:
			project.originalStartDate !== null ||
			project.originalTargetCompletionDate !== null,
		currentPeriod,
		plannedToDate,
	};
}

/**
 * Audit trail for one project. TWD roles only: the registry's administrative
 * history (budget revisions, date extensions) is TWD's internal record. SLW
 * sees the revised dates themselves on the project, not who changed them.
 */
export async function getProjectHistory(projectId: string) {
	const user = await getCurrentUser();
	if (user.role === "SLW_SUBMITTER") return [];

	const project = await prisma.project.findFirst({
		where: { AND: [{ id: projectId }, projectScopeFor(user.role)] },
		select: { id: true },
	});
	if (!project) return [];

	return prisma.activityLog.findMany({
		where: { entityType: "Project", entityId: projectId },
		orderBy: { createdAt: "desc" },
		take: 50,
		select: {
			id: true,
			action: true,
			details: true,
			createdAt: true,
			user: { select: { name: true, role: true } },
		},
	});
}
