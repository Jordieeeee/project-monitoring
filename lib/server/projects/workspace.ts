import "server-only";
import type { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pageNumber } from "@/lib/workspace";

// Includes old report/attachment events whose audit entries predate projectId metadata.
export function projectActivityWhere(projectId: string, reportIds: string[], documentIds: string[], attachmentIds: string[]): Prisma.ActivityLogWhereInput {
  return {
    OR: [
      { entityType: "Project", entityId: projectId },
      { details: { path: ["projectId"], equals: projectId } },
      { entityType: "ProgressReport", entityId: { in: reportIds } },
      { entityType: "Report", entityId: { in: reportIds } },
      { entityType: "Document", entityId: { in: documentIds } },
      { entityType: "Attachment", entityId: { in: attachmentIds } },
    ]
  };
}
export const ACTIVITY_PAGE_SIZE = 30;

export async function getProjectActivity(projectId: string, requestedPage?: string, pageSize: number = ACTIVITY_PAGE_SIZE) {
  const size = Math.max(1, Math.min(ACTIVITY_PAGE_SIZE, Math.floor(pageSize)));
  await getCurrentUser();
  const page = pageNumber(requestedPage);
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
  if (!project) return { entries: [], count: 0, page };
  const [reports, documents, attachments] = await Promise.all([
    prisma.progressReport.findMany({ where: { projectId }, select: { id: true } }),
    prisma.document.findMany({ where: { projectId }, select: { id: true } }),
    prisma.attachment.findMany({ where: { report: { projectId } }, select: { id: true } }),
  ]);
  const where = projectActivityWhere(projectId, reports.map(r => r.id), documents.map(d => d.id), attachments.map(a => a.id));
  const [entries, count] = await Promise.all([
    prisma.activityLog.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: size, skip: (page - 1) * size,
      select: { id: true, action: true, entityType: true, entityId: true, details: true, createdAt: true, user: { select: { name: true, role: true } } }
    }),
    prisma.activityLog.count({ where }),
  ]);
  return { entries, count, page };
}

