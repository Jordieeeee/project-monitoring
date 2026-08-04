import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
	canEditReport,
	editLockReason,
	reportScopeFor,
} from "@/lib/server/reports/lookups";

import { signObject } from "./storage";

/**
 * Reads for report attachments.
 *
 * Files are scoped exactly as rows are. Every function starts from the PARENT
 * REPORT under `reportScopeFor`, in the `where` clause — an attachment on a
 * report the caller cannot read does not exist as far as they are concerned,
 * and no signed URL is ever minted for one. That single join is what makes
 * cross-org isolation apply to bytes as well as to numbers, and it is why
 * `TWD_VIEWER` reaches attachments on APPROVED reports and nothing else without
 * a rule of its own.
 */

const ATTACHMENT_SELECT = {
	id: true,
	filename: true,
	fileSize: true,
	mimeType: true,
	uploadedAt: true,
	uploadedBy: {
		select: { id: true, name: true, role: true, org: { select: { name: true } } },
	},
} as const;

export type AttachmentItem = {
	id: string;
	filename: string;
	fileSize: number;
	mimeType: string;
	uploadedAt: Date;
	uploadedByName: string;
	uploadedByOrg: string;
};

export type AttachmentPanelData = {
	attachments: AttachmentItem[];
	/** True while the caller may still add or remove files. */
	canManage: boolean;
	/** Why not, when they may not. Null while they may. */
	lockReason: string | null;
};

function toItem(row: {
	id: string;
	filename: string;
	fileSize: number;
	mimeType: string;
	uploadedAt: Date;
	uploadedBy: { name: string; org: { name: string } };
}): AttachmentItem {
	return {
		id: row.id,
		filename: row.filename,
		fileSize: row.fileSize,
		mimeType: row.mimeType,
		uploadedAt: row.uploadedAt,
		uploadedByName: row.uploadedBy.name,
		uploadedByOrg: row.uploadedBy.org.name,
	};
}

/**
 * Every attachment on one report, plus whether this caller may change the set.
 *
 * Returns an empty, locked panel when the report is out of scope — the caller
 * cannot tell that from a report with no files, which is the point.
 */
export async function getReportAttachments(
	reportId: string,
): Promise<AttachmentPanelData> {
	const user = await getCurrentUser();

	const report = await prisma.progressReport.findFirst({
		where: { AND: [{ id: reportId }, reportScopeFor(user)] },
		select: {
			id: true,
			status: true,
			project: { select: { status: true } },
			submittedBy: { select: { orgId: true } },
			attachments: {
				orderBy: { uploadedAt: "asc" },
				select: ATTACHMENT_SELECT,
			},
		},
	});

	if (!report) {
		return { attachments: [], canManage: false, lockReason: null };
	}

	return {
		attachments: report.attachments.map(toItem),
		canManage: canEditReport(user, report),
		lockReason: editLockReason(user, report),
	};
}

/**
 * A short-lived URL for one attachment, or null.
 *
 * Null covers every refusal identically — the attachment does not exist, or its
 * report is outside the caller's scope. The caller is never told which.
 *
 * This is the only place a signed URL is created. Nothing upstream of it may
 * hold a storage path: `storagePath` is selected here and used here, and is
 * never part of any type that reaches a page or a client component.
 */
export async function getAttachmentDownloadUrl(
	attachmentId: string,
): Promise<{ url: string; filename: string } | null> {
	const user = await getCurrentUser();

	const attachment = await prisma.attachment.findFirst({
		where: {
			AND: [{ id: attachmentId }, { report: reportScopeFor(user) }],
		},
		select: {
			id: true,
			filename: true,
			mimeType: true,
			storagePath: true,
		},
	});
	if (!attachment) return null;

	const url = await signObject(
		attachment.storagePath,
		attachment.mimeType,
		attachment.filename,
	);
	return { url, filename: attachment.filename };
}
