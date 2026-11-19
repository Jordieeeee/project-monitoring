import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isInternalRole } from "@/lib/internal-access";


/** Historical attachments use the same internal identity scope as their reports. */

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
		where: { AND: [{ id: reportId }, (isInternalRole(user.role) ? { project: { deletedAt: null } } : { id: { in: [] } })] },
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
		canManage: false,
		lockReason: "Historical attachments are retained. Manage new files through Project documents.",
	};
}

/**
 * Where one historical attachment can be opened, or null.
 *
 * Null covers every refusal identically — the attachment does not exist, or its
 * report is outside the caller's scope. The caller is never told which.
 *
 * Historical attachments are served only from the office server, through the
 * repository copy made by `repository import` and `repository copy`. One that
 * has not been copied yet is reported as `not_local` rather than fetched from
 * the old cloud bucket, which this release no longer uses.
 */
export async function getAttachmentDownloadUrl(
	attachmentId: string,
): Promise<{ url: string; filename: string } | { notLocal: true } | null> {
	const user = await getCurrentUser();

	const attachment = await prisma.attachment.findFirst({
		where: {
			AND: [{ id: attachmentId }, { report: (isInternalRole(user.role) ? { project: { deletedAt: null } } : { id: { in: [] } }) }],
		},
		select: { id: true, filename: true },
	});
	if (!attachment) return null;

	const imported = await prisma.documentVersion.findUnique({ where: { sourceAttachmentId: attachmentId }, select: { id: true, documentId: true, backend: true, state: true } });
	if (imported?.backend !== "LOCAL") return { notLocal: true };
	if (imported.state !== "READY") return null;
	return { url: `/documents/${imported.documentId}/versions/${imported.id}`, filename: attachment.filename };
}
