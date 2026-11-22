"use server";

import "server-only";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";

import type { Prisma, ProjectStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { lstat, rm } from "node:fs/promises";

import { resolveStorageKey } from "@/lib/server/documents/storage";
import { PROJECT_DELETE_ROLES, PROJECT_LIFECYCLE_ROLES } from "@/lib/project-lifecycle";
import { prisma } from "@/lib/prisma";
import type { ActionState } from "@/lib/types/projects";

import { INTERNAL_ROLES } from "@/lib/internal-access";

import { PROJECT_DESCRIPTION_MAX } from "@/lib/constants";
/** A rule violation the user can understand and act on. */
class RegistryError extends Error {}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

function toFailure(error: unknown): ActionState {
	if ((error as { code?: string })?.code === "P2002") return { ok: false, fieldErrors: { name: ["A project with this title already exists. Open it to add files, or enter a different title."] } };
	if (error instanceof RegistryError || error instanceof ProjectUnavailableError) {
		return { ok: false, formError: error.message };
	}
	throw error;
}

/**
 * Archiving is reversible and deletes nothing — see `unarchiveProject` below.
 * The right to do it is `PROJECT_LIFECYCLE_ROLES` and is decided nowhere else.
 */
export async function archiveProject(
	projectId: string,
	_prevState: ActionState,
	_formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, ...PROJECT_LIFECYCLE_ROLES);

	const ipAddress = await clientIp();

	try {
		await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
			const existing = await tx.project.findUnique({
				where: { id: projectId },
				select: { status: true },
			});
			if (!existing) throw new RegistryError("That project no longer exists.");
			if (existing.status === "ARCHIVED") {
				throw new RegistryError("This project is already archived.");
			}

			await tx.project.update({
				where: { id: projectId },
				data: { status: "ARCHIVED" },
			});

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: projectId,
					action: "PROJECT_ARCHIVED",
					details: { status: { from: existing.status, to: "ARCHIVED" } },
					ipAddress,
				},
			});
		});
	} catch (error) {
		return toFailure(error);
	}

	revalidatePath("/dashboard");
  revalidatePath("/documents");
  revalidatePath("/projects");
	revalidatePath(`/projects/${projectId}`);
	return { ok: true };
}

/**
 * Put an archived project back into the active registry.
 *
 * Without this the Archived filter is a one-way door: a project archived by
 * mistake could only be recovered by hand-editing production, which is exactly
 * the class of repair the last-admin guard in module 7 exists to avoid.
 *
 * 🔴 IT RESTORES TO THE STATUS THE PROJECT ACTUALLY HELD, not to `ONGOING`.
 * The `PROJECT_ARCHIVED` row already recorded `status.from`, so the trail is
 * read rather than a second copy being kept. Today that is always `ONGOING`
 * because nothing in the system sets `COMPLETED` (CLAUDE.md §4) — but the day
 * a "mark as completed" path lands, a hardcoded `ONGOING` here would silently
 * reopen a finished project, and nothing on screen would say so. Falls back to
 * `ONGOING` when there is no trail to read.
 */
export async function unarchiveProject(
	projectId: string,
	_prevState: ActionState,
	_formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, ...PROJECT_LIFECYCLE_ROLES);

	const ipAddress = await clientIp();

	try {
		await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
			const existing = await tx.project.findUnique({
				where: { id: projectId },
				select: { status: true },
			});
			if (!existing) throw new RegistryError("That project no longer exists.");
			if (existing.status !== "ARCHIVED") {
				throw new RegistryError("This project is already active.");
			}

			const restoredTo = await statusBeforeArchiving(tx, projectId);

			await tx.project.update({
				where: { id: projectId },
				data: { status: restoredTo },
			});

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: projectId,
					action: "PROJECT_RESTORED",
					details: { status: { from: "ARCHIVED", to: restoredTo } },
					ipAddress,
				},
			});
		});
	} catch (error) {
		return toFailure(error);
	}

	revalidatePath("/dashboard");
  revalidatePath("/documents");
  revalidatePath("/projects");
	revalidatePath(`/projects/${projectId}`);
	return { ok: true };
}

/**
 * PERMANENTLY delete an archived project and everything it holds (2026-11-22,
 * the user's call): its documents and every version (rows AND bytes on disk),
 * its old progress reports with their review actions and attachment records,
 * baselines and milestones. Cannot be undone; only a backup brings it back.
 *
 * - Rights: `PROJECT_DELETE_ROLES` (Admin, GM), and only while ARCHIVED, so a
 *   project always passes through the reversible step first.
 * - The database's immutability guards refuse deleting file versions and
 *   official/historical reports. Migration `20261122090000_purge_archived_projects`
 *   lets them through only inside this transaction, for this project, while it
 *   is archived: `twd.purge_project` is set transaction-locally below.
 * - Database first, disk second (the same order as attachment removal): if the
 *   folder cannot be removed, the bytes are inert and unreferenced, which
 *   `npm run repository -- reconcile` reports; a missing row would be worse.
 * - One `PROJECT_PURGED` audit row, written in the same transaction, keeps the
 *   project's name, the actor, and what was removed. `activity_logs` has no
 *   foreign key to `projects`, so the row and the project's older history stay.
 */
export async function deleteArchivedProject(
	projectId: string,
	_prevState: ActionState,
	_formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, ...PROJECT_DELETE_ROLES);

	const ipAddress = await clientIp();

	try {
		await prisma.$transaction(async (tx) => {
			await lockProject(tx, projectId, { allowDeleted: true });
			const project = await tx.project.findUnique({
				where: { id: projectId },
				select: { name: true, status: true, description: true, createdAt: true },
			});
			if (!project) throw new RegistryError("That project no longer exists.");
			if (project.status !== "ARCHIVED") {
				throw new RegistryError("Only an archived project can be deleted. Archive it first.");
			}

			await tx.$queryRaw`SELECT set_config('twd.purge_project', ${projectId}, true)`;

			const files = await tx.document.findMany({
				where: { projectId },
				select: { title: true, _count: { select: { versions: true } } },
				orderBy: { title: "asc" },
			});
			const reports = await tx.progressReport.count({ where: { projectId } });

			// Children before parents; every table that points at the project.
			await tx.reportDocument.deleteMany({
				where: { OR: [{ report: { projectId } }, { version: { document: { projectId } } }] },
			});
			await tx.documentVersion.deleteMany({ where: { document: { projectId } } });
			await tx.document.deleteMany({ where: { projectId } });
			await tx.reviewAction.deleteMany({ where: { report: { projectId } } });
			await tx.progressReport.deleteMany({ where: { projectId } }); // attachments cascade
			await tx.projectTarget.deleteMany({ where: { projectId } });
			await tx.projectMilestone.deleteMany({ where: { projectId } });
			await tx.project.delete({ where: { id: projectId } });

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: projectId,
					action: "PROJECT_PURGED",
					details: {
						name: project.name,
						description: project.description,
						createdAt: project.createdAt.toISOString(),
						removed: {
							documents: files.length,
							versions: files.reduce((sum, file) => sum + file._count.versions, 0),
							reports,
						},
						// Names only, so the trail can say what went; capped for a huge project.
						files: files.slice(0, 200).map((file) => file.title),
					},
					ipAddress,
				},
			});
		});
	} catch (error) {
		return toFailure(error);
	}

	await removeProjectFolder(projectId);

	revalidatePath("/dashboard");
	revalidatePath("/projects");
	return { ok: true };
}

/** Removes `Uploads/Projects/<id>`, where every local file of the project lives. */
async function removeProjectFolder(projectId: string): Promise<void> {
	try {
		const folder = await resolveStorageKey(`Projects/${projectId}`);
		const info = await lstat(folder).catch((error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return null;
			throw error;
		});
		if (!info) return; // the project never had a local file
		if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("not a real directory");
		await rm(folder, { recursive: true, force: true, maxRetries: 3 });
	} catch (error) {
		// The records are already gone; leftover bytes are unreferenced and harmless.
		console.error(`Project ${projectId} was deleted, but its files folder could not be removed:`, error);
	}
}

/** The status recorded by the most recent `PROJECT_ARCHIVED` entry. */
async function statusBeforeArchiving(
	tx: Prisma.TransactionClient,
	projectId: string,
): Promise<ProjectStatus> {
	const archived = await tx.activityLog.findFirst({
		where: {
			entityType: "Project",
			entityId: projectId,
			action: "PROJECT_ARCHIVED",
		},
		orderBy: { createdAt: "desc" },
		select: { details: true },
	});

	const details = archived?.details;
	const from =
		typeof details === "object" &&
		details !== null &&
		"status" in details &&
		typeof (details as { status?: unknown }).status === "object" &&
		(details as { status: { from?: unknown } }).status !== null
			? (details as { status: { from?: unknown } }).status.from
			: undefined;

	// Never trust the trail to widen the outcome: only the two active statuses
	// are restorable, and anything else means the row predates this format.
	return from === "COMPLETED" || from === "ONGOING" ? from : "ONGOING";
}

/* =============================================================================
   NEW PROJECT (2026-11-19)
   ========================================================================== */

export type CreateProjectState = ActionState & { project?: { id: string; name: string } };

/**
 * Title and description only; files follow through the upload tray, each as
 * its own request with its own progress, so a slow file never holds the
 * project hostage and a failed one never undoes it.
 *
 * Admin and GM both create projects — they already could, by uploading under
 * a new title — and the title rule is the database's `twd_project_title()`
 * (case, spacing and Unicode form folded), under the same advisory lock the
 * upload path takes, so two PCs cannot create the same project at once.
 */
export async function createProject(_prev: CreateProjectState, form: FormData): Promise<CreateProjectState> {
	const user = await getCurrentUser();
	assertRole(user, ...INTERNAL_ROLES);
	const name = String(form.get("name") ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
	const description = String(form.get("description") ?? "").trim();
	const fieldErrors: Record<string, string[]> = {};
	if (!name) fieldErrors.name = ["Enter a project title."];
	else if (name.length > 200) fieldErrors.name = ["Keep the title to 200 characters or fewer."];
	if (description.length > PROJECT_DESCRIPTION_MAX) fieldErrors.description = [`Keep the description to ${PROJECT_DESCRIPTION_MAX.toLocaleString("en-US")} characters or fewer.`];
	if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

	const ipAddress = await clientIp();
	try {
		const project = await prisma.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('twd-project-title:' || twd_project_title(${name}), 0))::text AS locked`;
			const existing = await tx.$queryRaw<{ id: string; status: string; deleted: boolean }[]>`
				SELECT id, status, "deletedAt" IS NOT NULL AS deleted FROM projects WHERE twd_project_title(name) = twd_project_title(${name}) LIMIT 1`;
			if (existing[0]) {
				const where = existing[0].deleted ? " It was removed earlier." : existing[0].status === "ARCHIVED" ? " It is archived." : "";
				throw new RegistryError(`DUPLICATE:A project with this title already exists.${where} Open it to add files, or choose a different title.`);
			}
			const created = await tx.project.create({
				data: { name, description: description || null, createdById: user.id },
				select: { id: true, name: true },
			});
			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: created.id,
					action: "PROJECT_CREATED",
					details: { name, description: description || null, source: "NEW_PROJECT_FORM" },
					ipAddress,
				},
			});
			return created;
		});
		revalidatePath("/", "layout");
		return { ok: true, project, message: "Project created." };
	} catch (error) {
		if (error instanceof RegistryError && error.message.startsWith("DUPLICATE:")) {
			return { ok: false, fieldErrors: { name: [error.message.slice("DUPLICATE:".length)] } };
		}
		return toFailure(error);
	}
}
