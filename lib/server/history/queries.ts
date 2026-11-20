import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pageNumber } from "@/lib/workspace";
/** Retired records are read-only. No save, publish, approval or revision endpoint. */
export async function getHistoricalRecord(id: string) {
  await getCurrentUser();
  return prisma.progressReport.findUnique({ where: { id, project: { deletedAt: null } }, include: {
    project: { select: { id: true, name: true } },
    submittedBy: { select: { name: true } },
    reviewActions: { orderBy: { actedAt: "asc" }, include: { actedBy: { select: { name: true } } } },
    documents: { include: { version: { select: { id: true, documentId: true, filename: true, versionNo: true, state: true } } } },
  } });
}
export async function listHistoricalRecords(projectId: string, requestedPage?: string) {
  await getCurrentUser();
  const page = pageNumber(requestedPage);
  const project = await prisma.project.findUnique({ where: { id: projectId, deletedAt: null }, select: { id: true, name: true } });
  if (!project) return { project: null, records: [], count: 0, page };
  const [records, count] = await Promise.all([
    prisma.progressReport.findMany({ where: { projectId, project: { deletedAt: null } }, orderBy: [{ period: "desc" }, { revisionNo: "desc" }, { id: "asc" }], take: 30, skip: (page - 1) * 30,
      select: { id: true, period: true, revisionNo: true, status: true, submittedBy: { select: { name: true } } } }),
    prisma.progressReport.count({ where: { projectId, project: { deletedAt: null } } }),
  ]);
  return { project, records, count, page };
}
/** How many retained progress reports a project has — the project page links to them only when there are some. */
export async function countHistoricalRecords(projectId: string) {
  await getCurrentUser();
  return prisma.progressReport.count({ where: { projectId, project: { deletedAt: null } } });
}
