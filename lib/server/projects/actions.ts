"use server";

import "server-only";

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

import { type BaselineEntry, parseProjectForm } from "./schema";

/** A rule violation the user can understand and act on. */
class RegistryError extends Error {}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

function toFailure(error: unknown): ActionState {
	if (error instanceof RegistryError) {
		return { ok: false, formError: error.message };
	}
	throw error;
}

type FieldChange = { from: string; to: string };

function changed(from: string, to: string): FieldChange | null {
	return from === to ? null : { from, to };
}

function decimalString(value: { toString(): string }): string {
	const parsed = parsePesoInput(value.toString());
	return parsed.ok ? parsed.value : value.toString();
}

function dateString(value: Date): string {
	return value.toISOString().slice(0, 10);
}

function sameBaseline(
	existing: { period: string; plannedPercentage: { toString(): string } }[],
	next: BaselineEntry[],
): boolean {
	if (existing.length !== next.length) return false;
	const before = [...existing]
		.map((row) => `${row.period}:${Number(row.plannedPercentage.toString())}`)
		.sort();
	const after = [...next]
		.map((row) => `${row.period}:${Number(row.plannedPercentage)}`)
		.sort();
	return before.every((value, index) => value === after[index]);
}

export async function createProject(
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "ADMIN");

	const parsed = parseProjectForm(formData, { withBaseline: true });
	if (!parsed.ok) {
		return {
			ok: false,
			fieldErrors: parsed.fieldErrors,
			formError: parsed.formErrors[0],
		};
	}

	const baseline = parsed.data.baseline ?? [];
	const ipAddress = await clientIp();
	let projectId: string;

	try {
		projectId = await prisma.$transaction(async (tx) => {
			const project = await tx.project.create({
				data: {
					name: parsed.data.name,
					location: parsed.data.location,
					budget: parsed.data.budget,
					contractor: parsed.data.contractor,
					startDate: parsed.data.startDate,
					targetCompletionDate: parsed.data.targetCompletionDate,
					createdById: user.id,
					targets: {
						create: baseline.map((entry) => ({
							period: entry.period,
							plannedPercentage: entry.plannedPercentage,
						})),
					},
				},
				select: { id: true },
			});

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: project.id,
					action: "PROJECT_CREATED",
					details: {
						name: parsed.data.name,
						budget: parsed.data.budget,
						periods: baseline.length,
					},
					ipAddress,
				},
			});

			return project.id;
		});
	} catch (error) {
		return toFailure(error);
	}

	revalidatePath("/projects");
	redirect(`/projects/${projectId}`);
}

/**
 * Editing rules once progress reports exist:
 *   name / location / contractor / budget — editable, every change logged.
 *   startDate / targetCompletionDate      — editable, the original preserved.
 *   planned baseline                      — locked, it is what actuals are
 *                                           measured against.
 * The lock is decided from the database, never from the submitted form.
 */
export async function updateProject(
	projectId: string,
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "ADMIN");

	const reportsBeforeParse = await prisma.progressReport.count({
		where: { projectId },
	});
	const baselineLocked = reportsBeforeParse > 0;

	const parsed = parseProjectForm(formData, { withBaseline: !baselineLocked });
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
					targets: { select: { period: true, plannedPercentage: true } },
				},
			});
			if (!existing) throw new RegistryError("That project no longer exists.");
			if (existing.status === "ARCHIVED") {
				throw new RegistryError("Archived projects cannot be edited.");
			}

			// Authoritative re-check: a report submitted while this form was open
			// locks the baseline, even though the form was rendered unlocked.
			const reports = await tx.progressReport.count({ where: { projectId } });
			if (reports > 0 && parsed.data.baseline !== null) {
				throw new RegistryError(
					"A progress report was filed while you were editing. The planned baseline is now locked — reopen the project and try again.",
				);
			}
			if (reports === 0 && parsed.data.baseline === null) {
				throw new RegistryError(
					"This project changed while you were editing it. Reopen the project and try again.",
				);
			}

			const changes: Record<string, FieldChange> = {};
			const nameChange = changed(existing.name, parsed.data.name);
			if (nameChange) changes.name = nameChange;
			const locationChange = changed(existing.location, parsed.data.location);
			if (locationChange) changes.location = locationChange;
			const contractorChange = changed(
				existing.contractor,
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

			const baselineChanged =
				parsed.data.baseline !== null &&
				!sameBaseline(existing.targets, parsed.data.baseline);

			if (Object.keys(changes).length === 0 && !baselineChanged) return;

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

			if (baselineChanged && parsed.data.baseline) {
				// Safe only because no report references this project.
				await tx.projectTarget.deleteMany({ where: { projectId } });
				await tx.projectTarget.createMany({
					data: parsed.data.baseline.map((entry) => ({
						projectId,
						period: entry.period,
						plannedPercentage: entry.plannedPercentage,
					})),
				});
			}

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Project",
					entityId: projectId,
					action: "PROJECT_UPDATED",
					details: {
						...changes,
						...(baselineChanged
							? {
									baseline: {
										from: `${existing.targets.length} periods`,
										to: `${parsed.data.baseline?.length ?? 0} periods`,
									},
								}
							: {}),
					},
					ipAddress,
				},
			});
		});
	} catch (error) {
		return toFailure(error);
	}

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
