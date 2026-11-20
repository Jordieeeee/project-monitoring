import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { canDescribe, fileTypeFolder } from "@/lib/documents";
import { lockProject } from "@/lib/server/project-lock";
import { readOnlyReason } from "@/lib/project-lifecycle";
import { DocumentStorageError, stageFile, scanStagedFile, openStoredFile, finalizeFile, inspectUpload, discardStagedFile } from "./storage";

/** Scan first: failed validation must never leave an automatically created project. */
export async function uploadByTitle(options: {
  projectTitle: string; scopedProjectId?: string; title: string; operationId: string;
  user: { id: string; orgId: string }; bytes: Uint8Array;
  inspected: Awaited<ReturnType<typeof inspectUpload>>; description: string;
}) {
  const { projectTitle, scopedProjectId, title, operationId, user, bytes, inspected, description } = options;
  const id = randomUUID();
  const staging = await stageFile(id, bytes);
  try {
    await scanStagedFile(staging);
    await openStoredFile(staging, inspected.fileSize, inspected.sha256);
    return await prisma.$transaction(async tx => {
      // Serialize exact title resolution, including concurrent uploads from different PCs.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('twd-project-title:' || twd_project_title(${projectTitle}), 0))::text AS locked`;
      const matches = await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM projects WHERE twd_project_title(name)=twd_project_title(${projectTitle}) ORDER BY id LIMIT 2`;
      if (matches.length > 1 && !scopedProjectId) throw new DocumentStorageError("Several projects have this exact title. Upload from the intended project’s details, or ask an Administrator to give the projects distinct titles.");
      let projectId = scopedProjectId || matches[0]?.id;
      if (scopedProjectId && !matches.some(p => p.id === scopedProjectId)) {
        // Historical duplicates can exceed two: a scoped ID remains authoritative, never a fuzzy name.
        const scoped = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM projects WHERE id=${scopedProjectId} AND twd_project_title(name)=twd_project_title(${projectTitle})`;
        if (!scoped.length) throw new DocumentStorageError("This project was renamed or removed while you were uploading. Reload the page and upload again.");
      }
      let created = false;
      if (projectId) {
        await lockProject(tx, projectId);
        const project = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
        const stillMatches = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM projects WHERE id=${projectId} AND twd_project_title(name)=twd_project_title(${projectTitle})`;
        if (!stillMatches.length) throw new DocumentStorageError("The project title changed during upload. Check its title and retry.");
        const locked = readOnlyReason(project.status);
        if (locked) throw new DocumentStorageError(locked);
      } else {
        const project = await tx.project.create({ data: { name: projectTitle, createdById: user.id } });
        projectId = project.id;
        created = true;
      }
      const existing = await tx.documentVersion.findUnique({ where: { operationId }, include: { document: true } });
      if (existing) {
        if (existing.uploadedById !== user.id || existing.document.projectId !== projectId || existing.sha256 !== inspected.sha256 || existing.document.title !== title || existing.state !== "READY") throw new DocumentStorageError("This upload reference is already in use. Check your documents before retrying.");
        return { projectId, documentId: existing.documentId, created: false };
      }
      const doc = await tx.document.create({ data: { projectId, title } });
      const storageKey = `Projects/${projectId}/${fileTypeFolder(inspected.mimeType)}/${doc.id}/${id}${inspected.extension}`;
      await tx.documentVersion.create({ data: {
        id, documentId: doc.id, versionNo: 1, filename: inspected.filename, storageKey,
        mimeType: inspected.mimeType, fileSize: inspected.fileSize, sha256: inspected.sha256,
        uploadedById: user.id, operationId, state: "READY",
        description: description || null, descriptionState: description ? "MANUAL" : canDescribe(inspected.mimeType) ? "PENDING" : "UNAVAILABLE",
        descriptionSource: description ? "User supplied" : null, descriptionUpdatedAt: description ? new Date() : null,
      } });
      // Only the immutable unique file is created. Never overwrite or remove files on ambiguous commit errors.
      await finalizeFile(staging, storageKey);
      await tx.document.update({ where: { id: doc.id }, data: { currentVersionNo: 1 } });
      if (created) await tx.activityLog.create({ data: {
        userId: user.id, orgId: user.orgId, entityType: "Project", entityId: projectId,
        action: "PROJECT_CREATED", details: { name: projectTitle, source: "DOCUMENT_UPLOAD" },
      } });
      await tx.activityLog.create({ data: {
        userId: user.id, orgId: user.orgId, entityType: "Document", entityId: doc.id,
        action: "DOCUMENT_UPLOADED", details: { projectId, versionId: id, versionNo: 1, filename: inspected.filename, sha256: inspected.sha256, descriptionMode: description ? "MANUAL" : "AUTOMATIC" },
      } });
      return { projectId, documentId: doc.id, created };
    }, { timeout: 15000 });
  } finally {
    // Never delete final bytes: a connection loss can leave commit success uncertain.
    await discardStagedFile(staging).catch(() => console.error("[documents] temporary upload cleanup required"));
  }
}
