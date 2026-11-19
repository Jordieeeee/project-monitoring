"use server";

import "server-only";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";

import type { Prisma, ProjectStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { parsePesoInput } from "@/lib/money";
import { PROJECT_LIFECYCLE_ROLES } from "@/lib/project-lifecycle";
import { prisma } from "@/lib/prisma";
import type { ActionState } from "@/lib/types/projects";

import { parseProjectForm } from "./schema";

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

type FieldChange = { from: string; to: string };

function changed(from: string, to: string): FieldChange | null {
	return from === to ? null : { from, to };
}

function decimalString(value: { toString(): string } | null): string {
	if (!value) return "";
	const parsed = parsePesoInput(value.toString());
	return parsed.ok ? parsed.value : value.toString();
}

function dateString(value: Date | null): string {
	return value?.toISOString().slice(0, 10) ?? "";
}

/** Project metadata and date revisions remain editable; historical percentage baselines are never mutated. */
export async function updateProject(
	projectId: string,
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "ADMIN");

	const parsed = parseProjectForm(formData);
	if (!parsed.ok) {
		return {
			ok: false,
			fieldErrors: parsed.fieldErrors,
			formError: parsed.formErrors[0],
		};
	}

	const ipAddress = await clientIp();

	try {
		await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
			const existing = await tx.project.findUnique({
				where: { id: projectId },
				select: {
					name: true,
					location: true,
					contractor: true,
					budget: true,
					startDate: true,
					targetCompletionDate: true,
					originalStartDate: true,
					originalTargetCompletionDate: true,
					status: true,
				},
			});
			if (!existing) throw new RegistryError("That project no longer exists.");
			if (existing.status === "ARCHIVED") {
				throw new RegistryError("Archived projects cannot be edited.");
			}

			const reports = await tx.progressReport.count({ where: { projectId } });

			const changes: Record<string, FieldChange> = {};
			const nameChange = changed(existing.name, parsed.data.name);
			if (nameChange) changes.name = nameChange;
			const locationChange = changed(existing.location ?? "", parsed.data.location);
			if (locationChange) changes.location = locationChange;
			const contractorChange = changed(
				existing.contractor ?? "",
				parsed.data.contractor,
			);
			if (contractorChange) changes.contractor = contractorChange;
			const budgetChange = changed(
				decimalString(existing.budget),
				parsed.data.budget,
			);
			if (budgetChange) changes.budget = budgetChange;
			const startChange = changed(
				dateString(existing.startDate),
				dateString(parsed.data.startDate),
			);
			if (startChange) changes.startDate = startChange;
			const targetChange = changed(
				dateString(existing.targetCompletionDate),
				dateString(parsed.data.targetCompletionDate),
			);
			if (targetChange) changes.targetCompletionDate = targetChange;

			if (Object.keys(changes).length === 0) return;

			const data: Prisma.ProjectUpdateInput = {
				name: parsed.data.name,
				location: parsed.data.location,
				budget: parsed.data.budget,
				contractor: parsed.data.contractor,
				startDate: parsed.data.startDate,
				targetCompletionDate: parsed.data.targetCompletionDate,
			};

			// A date moved after reporting has started is a revision, not a
			// correction: keep the date the baseline was drawn against.
			if (reports > 0) {
				if (startChange && existing.originalStartDate === null) {
					data.originalStartDate = existing.startDate;
				}
				if (targetChange && existing.originalTargetCompletionDate === null) {
					data.originalTargetCompletionDate = existing.targetCompletionDate;
				}
			}

			await tx.project.update({ where: { id: projectId }, data });


			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: projectId,
					action: "PROJECT_UPDATED",
					details: {
						...changes,

					},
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
	redirect(`/projects/${projectId}`);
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
	assertRole(user, "ADMIN", "GM");
	const name = String(form.get("name") ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
	const description = String(form.get("description") ?? "").trim();
	const fieldErrors: Record<string, string[]> = {};
	if (!name) fieldErrors.name = ["Enter a project title."];
	else if (name.length > 200) fieldErrors.name = ["Keep the title to 200 characters or fewer."];
	if (description.length > 2000) fieldErrors.description = ["Keep the description to 2,000 characters or fewer."];
	if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

	const ipAddress = await clientIp();
	try {
		const project = await prisma.$transaction(async (tx) => {
			await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('twd-project-title:' || twd_project_title(${name}), 0))::text AS locked`;
			const existing = await tx.$queryRaw<{ id: string; status: string; deleted: boolean }[]>`
				SELECT id, status, "deletedAt" IS NOT NULL AS deleted FROM projects WHERE twd_project_title(name) = twd_project_title(${name}) LIMIT 1`;
			if (existing[0]) {
				const where = existing[0].deleted ? " It is in Project trash." : existing[0].status === "ARCHIVED" ? " It is archived." : "";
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
