"use server";

import "server-only";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import {
	MAX_ATTACHMENTS_PER_REPORT,
	storagePathFor,
	validateUpload,
} from "@/lib/attachments";
import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { canEditReport, editLockReason, reportScopeFor } from "@/lib/server/reports/lookups";
import type { ActionState } from "@/lib/types/forms";

import { putObject, removeObject, StorageError } from "./storage";

/**
 * Attach and remove evidence on a progress report.
 *
 * THE LOCK. Both actions gate on `canEditReport` — the same function
 * `getReport().canEdit` uses — so the evidence set freezes at the exact moment
 * the figures do. Once a report is SUBMITTED nothing can be added or removed by
 * SLW, and once it is APPROVED nothing can be added or removed by ANYONE,
 * ADMIN included. There is no privileged path around it, because there is only
 * one function deciding.
 *
 * ORPHAN HANDLING. Two stores must agree and they cannot be committed together,
 * so the ordering is chosen to make every possible failure leave the INERT
 * artifact rather than the BROKEN one:
 *
 *   upload  → storage first, database second. If the transaction fails, a
 *             compensating delete removes the object; if that delete also
 *             fails, what remains is an unreferenced private blob that no code
 *             path can sign a URL for, and which a prefix listing can reconcile
 *             against `attachments.id` later. The reverse order would leave a
 *             row pointing at nothing — a broken download in the official
 *             record, visible to the General Manager.
 *
 *   remove  → database first, storage second. Same reasoning mirrored: if the
 *             storage delete fails the row is already gone, so the worst case
 *             is again an unreachable blob rather than a listed file that
 *             404s.
 *
 * The attachment's primary key is generated BEFORE the upload and used as the
 * final path segment, so a blob and its row are matched one-to-one and
 * reconciliation is a set difference, not a guess.
 */

class AttachmentError extends Error {}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

function toFailure(error: unknown): ActionState {
	if (error instanceof AttachmentError) {
		return { ok: false, formError: error.message };
	}
	if (error instanceof StorageError) {
		console.error("[attachments] storage failure", error);
		return {
			ok: false,
			formError:
				"The file could not be stored. Nothing else on this report was changed — try again.",
		};
	}
	throw error;
}

/** The report, with everything the lock needs, scoped to the caller. */
async function loadEditableReport(
	user: { id: string; role: "ADMIN" | "SLW_SUBMITTER" | "GM" | "TWD_VIEWER"; orgId: string },
	reportId: string,
) {
	const report = await prisma.progressReport.findFirst({
		where: { AND: [{ id: reportId }, reportScopeFor(user)] },
		select: {
			id: true,
			projectId: true,
			status: true,
			project: { select: { id: true, status: true } },
			submittedBy: { select: { orgId: true } },
			_count: { select: { attachments: true } },
		},
	});

	if (!report) {
		throw new AttachmentError(
			"That report no longer exists, or it is not yours to change.",
		);
	}
	if (!canEditReport(user, report)) {
		throw new AttachmentError(
			editLockReason(user, report) ??
				"This report can no longer be changed.",
		);
	}
	return report;
}

/**
 * Attach one file to a report that is still editable.
 *
 * This is a SEPARATE action from `saveReport` and posts from a separate form,
 * so a rejected or failed upload can never discard what the submitter has typed
 * into the report itself — the single most abandonment-inducing failure this
 * system could have.
 */
export async function uploadAttachment(
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	// Reviewing is not filing. ADMIN is here for encode-on-behalf only.
	assertRole(user, "SLW_SUBMITTER", "ADMIN");

	const reportId = String(formData.get("reportId") ?? "").trim();
	const file = formData.get("file");

	try {
		if (!reportId) throw new AttachmentError("No report was named for this file.");
		if (!(file instanceof File)) {
			throw new AttachmentError("Choose a file to attach.");
		}

		const report = await loadEditableReport(user, reportId);

		if (report._count.attachments >= MAX_ATTACHMENTS_PER_REPORT) {
			throw new AttachmentError(
				`A report may carry at most ${MAX_ATTACHMENTS_PER_REPORT} attachments. Remove one before adding another.`,
			);
		}

		// The server's decision. The browser's checks were only a courtesy, and
		// the browser's claimed type and filename are treated as claims.
		const validated = validateUpload({
			name: file.name,
			type: file.type,
			size: file.size,
		});
		if (!validated.ok) throw new AttachmentError(validated.error);

		const attachmentId = randomUUID();
		const storagePath = storagePathFor({
			orgId: report.submittedBy.orgId,
			projectId: report.projectId,
			reportId: report.id,
			attachmentId,
			extension: validated.value.extension,
		});

		// Read the body once and measure what actually arrived, rather than
		// trusting `File.size` — the limit is enforced on real bytes.
		const bytes = await file.arrayBuffer();
		const recheck = validateUpload({
			name: file.name,
			type: file.type,
			size: bytes.byteLength,
		});
		if (!recheck.ok) throw new AttachmentError(recheck.error);

		const ipAddress = await clientIp();

		// 1. Storage.
		await putObject(storagePath, bytes, validated.value.mime);

		// 2. Database, atomically with its audit entry.
		try {
			await prisma.$transaction(async (tx) => {
				await tx.attachment.create({
					data: {
						id: attachmentId,
						reportId: report.id,
						filename: validated.value.filename,
						storagePath,
						fileSize: bytes.byteLength,
						mimeType: validated.value.mime,
						// The acting user, always. Never impersonated as SLW.
						uploadedById: user.id,
					},
				});
				await tx.activityLog.create({
					data: {
						userId: user.id,
						orgId: user.orgId,
						entityType: "Attachment",
						entityId: attachmentId,
						action: "ATTACHMENT_UPLOADED",
						details: {
							reportId: report.id,
							projectId: report.projectId,
							filename: validated.value.filename,
							mimeType: validated.value.mime,
							fileSize: bytes.byteLength,
							encodedOnBehalf: user.role === "ADMIN",
						},
						ipAddress,
					},
				});
			});
		} catch (error) {
			// Compensate: the object exists but nothing references it.
			await removeObject(storagePath);
			throw error;
		}

		revalidatePath(`/reports/${report.id}`);
		revalidatePath(`/reports/${report.id}/edit`);
		return { ok: true };
	} catch (error) {
		return toFailure(error);
	}
}

/**
 * Remove an attachment while the report is still the submitting side's.
 *
 * A hard delete, deliberately. CLAUDE.md §6 forbids hard-deleting RECORD — a
 * project, a user, a report. A file on an unsubmitted draft has never been
 * record: it cannot have been seen by TWD, because the report has never left
 * the submitter. The moment it could have been seen, this action refuses. The
 * `ActivityLog` entry keeps the filename, size and type permanently, so the
 * removal is reconstructible from the audit trail without a soft-delete column
 * and the migration it would need.
 */
export async function removeAttachment(
	attachmentId: string,
	_prevState: ActionState,
	_formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "SLW_SUBMITTER", "ADMIN");

	try {
		const attachment = await prisma.attachment.findFirst({
			where: { AND: [{ id: attachmentId }, { report: reportScopeFor(user) }] },
			select: {
				id: true,
				filename: true,
				fileSize: true,
				mimeType: true,
				storagePath: true,
				reportId: true,
			},
		});
		if (!attachment) {
			throw new AttachmentError(
				"That file is no longer attached to this report.",
			);
		}

		// Re-checks the lock against the parent report, not against the file.
		const report = await loadEditableReport(user, attachment.reportId);
		const ipAddress = await clientIp();

		// 1. Database, atomically with its audit entry.
		await prisma.$transaction(async (tx) => {
			const deleted = await tx.attachment.deleteMany({
				where: { id: attachment.id },
			});
			if (deleted.count === 0) {
				throw new AttachmentError(
					"That file is no longer attached to this report.",
				);
			}
			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "Attachment",
					entityId: attachment.id,
					action: "ATTACHMENT_REMOVED",
					details: {
						reportId: attachment.reportId,
						projectId: report.projectId,
						filename: attachment.filename,
						mimeType: attachment.mimeType,
						fileSize: attachment.fileSize,
					},
					ipAddress,
				},
			});
		});

		// 2. Storage, best effort. The row is already gone, so a failure here
		//    leaves an unreachable object rather than a listed file that 404s.
		await removeObject(attachment.storagePath);

		revalidatePath(`/reports/${attachment.reportId}`);
		revalidatePath(`/reports/${attachment.reportId}/edit`);
		return { ok: true };
	} catch (error) {
		return toFailure(error);
	}
}
