import "server-only";
import type { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pageNumber } from "@/lib/workspace";
import { INTERNAL_ROLES, hasAdminRights } from "@/lib/internal-access";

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
export async function getProjectActivity(projectId: string, requestedPage?: string) {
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
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30, skip: (page - 1) * 30,
      select: { id: true, action: true, entityType: true, entityId: true, details: true, createdAt: true, user: { select: { name: true, role: true } } }
    }),
    prisma.activityLog.count({ where }),
  ]);
  return { entries, count, page };
}


/**
 * Milestones for a project's Overview, plus the people a milestone or the
 * project can be assigned to — the latter only when the caller can edit
 * (ADMIN, project not archived), so a reader never loads choices they cannot use.
 * Moved here from the panel component (2026-11-19): Prisma is only imported
 * under lib/server (CLAUDE.md §7.2).
 */
export async function getProjectMaintenance(projectId: string, projectStatus: string) {
  const user = await getCurrentUser();
  const editable = hasAdminRights(user.role) && projectStatus !== "ARCHIVED";
  const [milestones, personnel] = await Promise.all([
    prisma.projectMilestone.findMany({
      where: { projectId }, orderBy: { dueDate: "asc" },
      select: { id: true, title: true, dueDate: true, completedAt: true, responsibleId: true, responsible: { select: { name: true } } },
    }),
    editable ? prisma.user.findMany({
      where: { status: "ACTIVE", role: { in: [...INTERNAL_ROLES] }, org: { type: "TWD" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),
  ]);
  return { editable, milestones, personnel };
}
