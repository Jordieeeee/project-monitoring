import "server-only";

import type { Prisma, ProjectStatus, UserRole } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Shared registry scope: internal roles see all projects, retired roles none. */
export function projectScopeFor(role: UserRole, trash = false): Prisma.ProjectWhereInput {
	if (role !== "ADMIN" && role !== "GM") return { id: { in: [] } };
	return { deletedAt: trash && role === "ADMIN" ? { not: null } : null };
}

/** Statuses a role is allowed to filter by, used to keep the UI honest. */
export function visibleStatusesFor(role: UserRole): ProjectStatus[] {
	if (role !== "ADMIN" && role !== "GM") return [];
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
export async function listProjects(options: { status?: string; q?: string; trash?: boolean } = {}) {
	const user = await getCurrentUser();
	const scope = projectScopeFor(user.role, options.trash);

	const requested = options.trash && user.role === "ADMIN" ? undefined : options.status;
	const statusFilter: Prisma.ProjectWhereInput =
		requested && visibleStatusesFor(user.role).includes(requested as ProjectStatus)
			? { status: requested as ProjectStatus }
			: {};

	const projects = await prisma.project.findMany({
		where: { AND: [scope, statusFilter, ...(options.q ? [{ OR: [
        { name: { contains: options.q.slice(0,180), mode: "insensitive" as const } },
        { location: { contains: options.q.slice(0,180), mode: "insensitive" as const } },
        { contractor: { contains: options.q.slice(0,180), mode: "insensitive" as const } },
      ] }] : [])] },
		orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "asc" }],
		select: {
			id: true,
			name: true,
			location: true,
			status: true,
      createdAt: true,
      createdBy: { select: { name: true } },
      _count: { select: { documents: { where: { deletedAt: null, currentVersionNo: { gt: 0 }, currentMimeType: { not: null } } } } },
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
 * outside the caller's scope — the caller cannot tell the difference.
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
			description: true,
      responsibleId: true,
      responsible: { select: { name: true } },
      completedAt: true,
      createdAt: true,
			updatedAt: true,
			createdBy: { select: { name: true, email: true } },

		},
	});

	if (!project) return null;

	const isArchived = project.status === "ARCHIVED";

	return {
		...project,
		user,
		/** Descriptive fields, budget and dates stay editable for an ADMIN. */
		canEditDetails: !isArchived,
		datesRevised:
			project.originalStartDate !== null ||
			project.originalTargetCompletionDate !== null,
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
