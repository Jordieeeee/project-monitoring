import "server-only";

import { Prisma, type ProjectStatus, type UserRole } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { addDays, isValidIso } from "@/lib/calendar";
import { prisma } from "@/lib/prisma";
import { hasAdminRights, isInternalRole } from "@/lib/internal-access";
import { canArchiveProject, canRestoreProject, isProjectReadOnly } from "@/lib/project-lifecycle";
import { countHistoricalRecords } from "@/lib/server/history/queries";

import { getProjectActivity } from "./workspace";

/**
 * Shared registry scope: internal roles see all projects, retired roles none.
 * `deletedAt: null` stays although project trash is retired (2026-11-19) and
 * nothing sets it any more — it costs nothing and keeps any stray row out.
 */
export function projectScopeFor(role: UserRole): Prisma.ProjectWhereInput {
	if (!isInternalRole(role)) return { id: { in: [] } };
	return { deletedAt: null };
}

/** Statuses a role is allowed to filter by, used to keep the UI honest. */
export function visibleStatusesFor(role: UserRole): ProjectStatus[] {
	if (!isInternalRole(role)) return [];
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
export async function listProjects(options: { status?: string; q?: string } = {}) {
	const user = await getCurrentUser();
	const scope = projectScopeFor(user.role);

	const requested = options.status;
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
			targetCompletionDate: true,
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
			// Shown on the Documents tab, so the reader knows before opening it whether anything is there.
			_count: { select: { documents: { where: { deletedAt: null, currentVersionNo: { gt: 0 }, currentMimeType: { not: null } } } } },
		},
	});

	if (!project) return null;

	return {
		...project,
		user,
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

/* =============================================================================
   PROJECT WORKSPACE (2026-11-19) — cards, sidebar, details drawer
   ========================================================================== */

export const PROJECTS_PER_PAGE = 12;
export const PROJECT_FILTERS = {
	current: "Current",
	ONGOING: "Ongoing",
	COMPLETED: "Completed",
	ARCHIVED: "Archived",
	all: "All projects",
} as const;
export type ProjectFilter = keyof typeof PROJECT_FILTERS;

/**
 * The Projects calendar filter: a From–To range of days on the District's
 * clock, applied to "last updated". Both ends are inclusive. A reversed pair is
 * put in order, a single end stands for one day, and anything that is not a
 * real "YYYY-MM-DD" is ignored rather than failing the page.
 */
export function projectDateRange(from?: string, to?: string): { from: string; to: string } | null {
	const start = from && isValidIso(from) ? from : null;
	const end = to && isValidIso(to) ? to : null;
	if (!start && !end) return null;
	const a = start ?? end!, b = end ?? start!;
	return a <= b ? { from: a, to: b } : { from: b, to: a };
}

/** Midnight at the start of a Manila calendar day, as an instant. */
function manilaMidnight(iso: string): Date {
	return new Date(`${iso}T00:00:00+08:00`);
}
export function projectFilter(value?: string): ProjectFilter {
	return value && Object.hasOwn(PROJECT_FILTERS, value) ? (value as ProjectFilter) : "current";
}

export type ProjectCard = {
	id: string;
	name: string;
	description: string | null;
	status: ProjectStatus;
	createdAt: Date;
	createdByName: string;
	files: number;
	lastUpdated: Date;
};

/**
 * "Last updated" is the newest of the project row's own change and any file's
 * upload, rename or trash — the project row alone never moves when a file is
 * added, which is the commonest change a project has.
 */
const PROJECT_STATS = Prisma.sql`
	WITH stats AS (
		SELECT d."projectId",
		       COUNT(*) FILTER (WHERE d."deletedAt" IS NULL)::integer AS files,
		       MAX(GREATEST(d."updatedAt", v."uploadedAt")) AS "lastFile"
		FROM documents d
		JOIN document_versions v ON v."documentId" = d.id AND v."versionNo" = d."currentVersionNo" AND v.state = 'READY'
		WHERE d."currentVersionNo" > 0
		GROUP BY d."projectId"
	)`;

/** "Last updated" for a row joined to `stats` as `s`: what the cards show, sort by and filter on. */
const LAST_UPDATED = Prisma.sql`GREATEST(p."updatedAt", COALESCE(s."lastFile", p."updatedAt"))`;

export async function listProjectCards(options: { q?: string; filter?: string; from?: string; to?: string; page?: string } = {}) {
	const user = await getCurrentUser();
	if (!isInternalRole(user.role)) return { user, projects: [] as ProjectCard[], total: 0, page: 1, pages: 1, filter: projectFilter(), range: null };
	const filter = projectFilter(options.filter);
	const range = projectDateRange(options.from, options.to);
	const q = options.q?.trim().slice(0, 180) ?? "";
	const page = Math.max(1, Math.min(10000, Math.floor(Number(options.page) || 1)));
	const status =
		filter === "current" ? Prisma.sql`AND p.status <> 'ARCHIVED'`
		: filter === "all" ? Prisma.empty
		: Prisma.sql`AND p.status = ${filter}::"ProjectStatus"`;
	// `%` and `_` typed into the box are text to find, not LIKE wildcards:
	// unescaped, a search for "%" listed every project.
	const pattern = `%${q.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
	const search = q ? Prisma.sql`AND (p.name ILIKE ${pattern} OR p.description ILIKE ${pattern})` : Prisma.empty;
	const dates = range
		? Prisma.sql`AND ${LAST_UPDATED} >= ${manilaMidnight(range.from)} AND ${LAST_UPDATED} < ${manilaMidnight(addDays(range.to, 1))}`
		: Prisma.empty;

	const rows = await prisma.$queryRaw<(ProjectCard & { total: number })[]>`
		${PROJECT_STATS}
		SELECT p.id, p.name, p.description, p.status, p."createdAt", u.name AS "createdByName",
		       COALESCE(s.files, 0) AS files,
		       ${LAST_UPDATED} AS "lastUpdated",
		       COUNT(*) OVER ()::integer AS total
		FROM projects p
		JOIN users u ON u.id = p."createdById"
		LEFT JOIN stats s ON s."projectId" = p.id
		WHERE p."deletedAt" IS NULL ${status} ${search} ${dates}
		ORDER BY "lastUpdated" DESC, p.id
		LIMIT ${PROJECTS_PER_PAGE} OFFSET ${(page - 1) * PROJECTS_PER_PAGE}
	`;
	const total = rows[0]?.total ?? (page > 1 ? await countCards(Prisma.sql`${status} ${search} ${dates}`) : 0);
	// A page past the end (an old link, a project deleted since) shows the last
	// page rather than the "No projects yet" state, which is false when there are some.
	const pages = Math.max(1, Math.ceil(total / PROJECTS_PER_PAGE));
	if (!rows.length && total > 0 && page > pages) {
		return listProjectCards({ ...options, page: String(pages) });
	}
	return {
		user,
		projects: rows.map(({ total: _total, ...row }) => row),
		total,
		page,
		pages,
		filter,
		range,
	};
}

/** Only for a page past the end, where the window count has no row to ride on. */
async function countCards(conditions: Prisma.Sql): Promise<number> {
	const [row] = await prisma.$queryRaw<{ count: number }[]>`
		${PROJECT_STATS}
		SELECT COUNT(*)::integer AS count FROM projects p
		LEFT JOIN stats s ON s."projectId" = p.id
		WHERE p."deletedAt" IS NULL ${conditions}`;
	return row?.count ?? 0;
}

/** The sidebar's short list: the projects most recently worked on. */
export async function listRecentProjects(limit = 6) {
	const user = await getCurrentUser();
	if (!isInternalRole(user.role)) return [];
	return prisma.$queryRaw<{ id: string; name: string }[]>`
		${PROJECT_STATS}
		SELECT p.id, p.name
		FROM projects p LEFT JOIN stats s ON s."projectId" = p.id
		WHERE p."deletedAt" IS NULL AND p.status <> 'ARCHIVED'
		ORDER BY GREATEST(p."updatedAt", COALESCE(s."lastFile", p."updatedAt")) DESC, p.id
		LIMIT ${limit}
	`;
}

/** How many changes the drawer shows before "See all activity". */
export const RECENT_ACTIVITY = 5;

export type ProjectFile = {
	documentId: string;
	versionId: string;
	versionNo: number;
	title: string;
	filename: string;
	mimeType: string;
	fileSize: number;
	uploadedAt: Date;
	uploadedByName: string;
	/** The current version's description, shown in the file viewer. */
	description: string | null;
	/** GENERATED (read automatically from the file), MANUAL, PENDING/PROCESSING, or UNAVAILABLE. */
	descriptionState: string;
};

/**
 * Everything the details drawer shows, or null when the project does not exist
 * or is in trash. Files are the CURRENT successful version of each document;
 * earlier versions stay in the database (the file page that listed them was
 * removed 2026-11-20).
 */
export async function getProjectPanel(id: string) {
	const user = await getCurrentUser();
	if (!isInternalRole(user.role)) return null;
	const project = await prisma.project.findFirst({
		where: { id, deletedAt: null },
		select: { id: true, name: true, description: true, status: true, createdAt: true, updatedAt: true, completedAt: true, createdBy: { select: { name: true } } },
	});
	if (!project) return null;
	const [activity, historicalReports] = await Promise.all([
		getProjectActivity(id, undefined, RECENT_ACTIVITY),
		countHistoricalRecords(id),
	]);
	const documents = await prisma.document.findMany({
		where: { projectId: id, currentVersionNo: { gt: 0 } },
		orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
		select: {
			id: true,
			title: true,
			deletedAt: true,
			updatedAt: true,
			currentVersionNo: true,
			versions: {
				where: { state: "READY" },
				orderBy: { versionNo: "desc" },
				take: 1,
				select: { id: true, versionNo: true, filename: true, mimeType: true, fileSize: true, uploadedAt: true, description: true, descriptionState: true, uploadedBy: { select: { name: true } } },
			},
		},
	});
	const toFile = (doc: (typeof documents)[number]): ProjectFile | null => {
		const version = doc.versions[0];
		if (!version) return null;
		return {
			documentId: doc.id,
			versionId: version.id,
			versionNo: version.versionNo,
			title: doc.title,
			filename: version.filename,
			mimeType: version.mimeType,
			fileSize: version.fileSize,
			uploadedAt: version.uploadedAt,
			uploadedByName: version.uploadedBy.name,
			description: version.description,
			descriptionState: version.descriptionState,
		};
	};
	const files = documents.filter((doc) => !doc.deletedAt).map(toFile).filter((file): file is ProjectFile => file !== null);
	const deleted = hasAdminRights(user.role) ? documents.filter((doc) => doc.deletedAt).map(toFile).filter((file): file is ProjectFile => file !== null) : [];
	const lastFile = documents.reduce<Date | null>((latest, doc) => {
		const at = doc.versions[0] ? new Date(Math.max(doc.updatedAt.getTime(), doc.versions[0].uploadedAt.getTime())) : doc.updatedAt;
		return !latest || at > latest ? at : latest;
	}, null);
	const archived = project.status === "ARCHIVED";
	// Completed and archived projects are closed records: view and download only.
	const readOnly = isProjectReadOnly(project.status);
	return {
		project: {
			id: project.id,
			name: project.name,
			description: project.description,
			status: project.status,
			createdAt: project.createdAt,
			completedAt: project.completedAt,
			createdByName: project.createdBy.name,
			lastUpdated: lastFile && lastFile > project.updatedAt ? lastFile : project.updatedAt,
			totalBytes: files.reduce((sum, file) => sum + file.fileSize, 0),
		},
		files,
		deleted,
		/** The latest few changes; the drawer's "See all activity" dialog pages through the rest. */
		activity: { entries: activity.entries, total: activity.count },
		/** Retained SLW progress reports from before 2026-10-11; linked only when there are some. */
		historicalReports,
		/** Upload and replace: Admin and GM. Rename, delete and restore: Admin only. Ongoing projects only. */
		canUpload: !readOnly,
		canManage: hasAdminRights(user.role) && !readOnly,
		/** Edit the description: Admin, ongoing projects only. */
		canEdit: hasAdminRights(user.role) && !readOnly,
		/** Mark as completed / Reopen: Admin, any project that is not archived. */
		canChangeCompletion: hasAdminRights(user.role) && !archived,
		/** Archive / Restore: `PROJECT_LIFECYCLE_ROLES` (Admin, GM, Finance), the same rule the cards use. */
		canArchive: canArchiveProject({ role: user.role, status: project.status }),
		canRestore: canRestoreProject({ role: user.role, status: project.status }),
	};
}
export type ProjectPanel = NonNullable<Awaited<ReturnType<typeof getProjectPanel>>>;
