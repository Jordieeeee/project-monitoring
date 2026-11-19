import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { documentCategory, DOCUMENT_UPLOAD_ROLES, fileType, FILE_TYPES } from "@/lib/documents";
import { scheduleDescriptions } from "./descriptions";
import { pageNumber } from "@/lib/workspace";
import { hasAdminRights } from "@/lib/internal-access";

export const VERSION_METADATA = {
  id: true,
  description: true,
  descriptionState: true,
  descriptionSource: true,
  descriptionUpdatedAt: true,
  descriptionRevision: true,
  descriptionError: true,
  versionNo: true,
  filename: true,
  mimeType: true,
  fileSize: true,
  sha256: true,
  state: true,
  backend: true,
  uploadedAt: true,
  replacementNote: true,
  failureReason: true,
  uploadedBy: { select: { name: true } },
} as const;
export async function listDocuments(options: {
  projectId?: string;
  q?: string;
  fileType?: string;
  category?: string;
  trash?: boolean;
  page?: number;
}) {
  const user = await getCurrentUser();
  scheduleDescriptions();
  const page = pageNumber(options.page);
  const type = fileType(options.fileType ?? "");
  const category = documentCategory(options.category ?? "");
  const where = {
    project: { deletedAt: null },
    ...(options.projectId ? { projectId: options.projectId } : {}),
    deletedAt: options.trash && hasAdminRights(user.role) ? { not: null } : null,
    ...(type ? { currentMimeType: { in: [...FILE_TYPES[type].mimes] } } : {}),
    ...(category ? { category } : {}),
    ...(options.q
      ? {
          OR: [
            {
              title: {
                contains: options.q.slice(0, 180),
                mode: "insensitive" as const,
              },
            },
            {
              project: {
                name: {
                  contains: options.q.slice(0, 180),
                  mode: "insensitive" as const,
                },
              },
            },
            {
              versions: {
                some: {
                  filename: {
                    contains: options.q.slice(0, 180),
                    mode: "insensitive" as const,
                  },
                },
              },
            },
          ],
        }
      : {}),
  };
  const [documents, count, projects] = await Promise.all([
    prisma.document.findMany({
      where,
      take: 40,
      skip: (page - 1) * 40,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        category: true,
        currentVersionNo: true,
        deletedAt: true,
        project: { select: { id: true, name: true, status: true } },
        versions: {
          orderBy: { versionNo: "desc" },
          take: 1,
          select: VERSION_METADATA,
        },
      },
    }),
    prisma.document.count({ where }),
    options.projectId ? prisma.project.findMany({
      where: { id: options.projectId, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, status: true },
    }) : Promise.resolve([]),
  ]);
  // Most documents already include their current version as the latest row.
  // Fetch separately only after a failed/pending replacement or inconsistent
  // metadata; preserve the previous available version rather than replacing it.
  const unresolved = documents.filter(doc => doc.currentVersionNo > 0 && doc.versions[0]?.versionNo !== doc.currentVersionNo);
  const current = unresolved.length ? await prisma.documentVersion.findMany({
    where: { OR: unresolved.map(doc => ({ documentId: doc.id, versionNo: doc.currentVersionNo })) },
    select: { ...VERSION_METADATA, documentId: true },
  }) : [];
  const currentByDocument = new Map(current.map(version => [version.documentId, version]));
  return { user, documents: documents.map(doc => ({
    ...doc,
    currentVersion: doc.currentVersionNo > 0 && doc.versions[0]?.versionNo === doc.currentVersionNo
      ? { ...doc.versions[0], documentId: doc.id }
      : currentByDocument.get(doc.id) ?? null,
  })), count, projects, page };
}

/**
 * The projects an uploader can choose from, so the upload form can say BEFORE
 * anything is sent whether a typed title lands in an existing project or
 * creates a new one. Names and status only; the server still decides by
 * `twd_project_title()` when the upload arrives.
 */
export async function listUploadTargets() {
  const user = await getCurrentUser();
  if (!DOCUMENT_UPLOAD_ROLES.some(role => role === user.role)) return [];
  return prisma.project.findMany({
    where: { deletedAt: null },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: 500,
    select: { id: true, name: true, status: true },
  });
}

/** Read-only discovery of historical files; no import or storage changes. */
export async function getHistoricalProjectFiles(projectId: string, requestedPage?: string, q?: string) {
  await getCurrentUser();
  const page = pageNumber(requestedPage);
  const imported = await prisma.documentVersion.findMany({
    where: { state: "READY", sourceAttachmentId: { not: null }, document: { projectId, deletedAt: null } },
    select: { sourceAttachmentId: true },
  });
  const where = { report: { projectId, project: { deletedAt: null } }, id: { notIn: imported.map(v => v.sourceAttachmentId!).filter(Boolean) },
    ...(q ? { filename: { contains: q.slice(0,180), mode: "insensitive" as const } } : {}) };
  const [files, count] = await Promise.all([
    prisma.attachment.findMany({ where, take: 30, skip: (page - 1) * 30, orderBy: [{ uploadedAt: "desc" }, { id: "asc" }],
      select: { id: true, filename: true, fileSize: true, mimeType: true, uploadedAt: true, reportId: true, uploadedBy: { select: { name: true } } } }),
    prisma.attachment.count({ where }),
  ]);
  return { files, count, page };
}
export async function getDocument(id: string) {
  const user = await getCurrentUser();
  scheduleDescriptions();
  const doc = await prisma.document.findFirst({
    where: { id, project: { deletedAt: null }, ...(!hasAdminRights(user.role) ? { deletedAt: null } : {}) },
    select: {
      id: true,
      title: true,
      category: true,
      currentVersionNo: true,
      deletedAt: true,
      project: { select: { id: true, name: true, status: true } },
      versions: { orderBy: { versionNo: "desc" }, select: VERSION_METADATA },
    },
  });
  return doc ? { ...doc, user } : null;
}
export async function getDocumentDelivery(
  documentId: string,
  versionId: string,
) {
  await getCurrentUser();
  const version = await prisma.documentVersion.findFirst({
    where: {
      id: versionId,
      documentId,
      state: "READY",
      document: { project: { deletedAt: null } },
      OR: [
        { document: { deletedAt: null } },
        {
          reports: {
            some: { report: { status: { in: ["APPROVED", "PUBLISHED"] } } },
          },
        },
      ],
    },
    include: { document: { select: { projectId: true } } },
  });
  if (!version) return null;
  // Historical files are served only from the office server. One still recorded
  // against the old cloud bucket has not been copied yet (repository copy).
  if (version.backend === "SUPABASE") return { kind: "not_local" as const, version };
  return { kind: "local" as const, version };
}
