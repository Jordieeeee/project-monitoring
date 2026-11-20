"use server";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { canDescribe, documentCategory, fileTypeFolder, DOCUMENT_UPLOAD_ROLES } from "@/lib/documents";
import type { DocumentCategory } from "@prisma/client";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";
import type { ActionState } from "@/lib/types/forms";
import {
  DocumentStorageError,
  inspectUpload,
  stageFile,
  scanStagedFile,
  finalizeFile,
  uploadReadiness,
  openStoredFile,
} from "./storage";

import { uploadByTitle } from "./title-upload";
import { scheduleDescriptions } from "./descriptions";
import { ADMIN_ROLES } from "@/lib/internal-access";
import { readOnlyReason } from "@/lib/project-lifecycle";

let activeUploads = 0;
function refresh(projectId: string, id?: string) {
  revalidatePath("/dashboard");
  revalidatePath("/projects");
  revalidatePath("/documents");
  revalidatePath(`/projects/${projectId}`);
  if (id) revalidatePath(`/documents/${id}`);
}
function failure(error: unknown): ActionState {
  if (error instanceof DocumentStorageError || error instanceof ProjectUnavailableError)
    return { ok: false, formError: error.message };
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "ENOSPC" || code === "EDQUOT") return { ok: false, formError: "The backend document storage is full. Contact the administrator; the previous version is retained." };
  if (["EACCES", "EPERM", "EROFS", "ENOENT"].includes(code ?? "")) return { ok: false, formError: "The backend cannot write to document storage. Ask the administrator to check the storage volume and service-account permissions, then run npm run storage:check." };
  console.error("[documents] operation failed", error);
  return {
    ok: false,
    formError:
      "The file could not be saved. Retry, or contact an administrator; no existing version was overwritten.",
  };
}

/**
 * What happens to the description, said truthfully: PowerPoint and ZIP files
 * are never described automatically, so "being prepared" was a promise nothing
 * kept for them.
 */
function savedDescriptionNote(manualDescription: string, mimeType: string): string {
  if (manualDescription) return " Your description was saved with it.";
  return canDescribe(mimeType) ? " Its description is being prepared." : "";
}

export async function uploadDocument(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...DOCUMENT_UPLOAD_ROLES);
  if (activeUploads >= 2)
    return {
      ok: false,
      formError: "Uploads are busy. Please try again shortly.",
    };
  activeUploads++;
  let versionId: string | undefined;
  try {
    const file = form.get("file");
    if (
      !(file instanceof File) ||
      file.size > MAX_ATTACHMENT_BYTES ||
      !file.size
    )
      throw new DocumentStorageError(
        "Choose a non-empty file of at most 20 MiB.",
      );
    const projectId = String(form.get("projectId") ?? "");
    const documentId = String(form.get("documentId") ?? "");
    const projectTitle = String(form.get("projectTitle") ?? "").trim().normalize("NFC");
    if (!documentId && (!projectTitle || projectTitle.length > 200))
      throw new DocumentStorageError("Enter a project title of 1–200 characters.");
    const title = String(form.get("title") ?? (documentId ? file.name : "")).trim();
    if (!title || title.length > 180)
      throw new DocumentStorageError(
        "Enter a title of at most 180 characters.",
      );
    const manualDescription = String(form.get("description") ?? "").trim();
    if (manualDescription.length > 2000) throw new DocumentStorageError("Description must be 2000 characters or fewer.");
    const note = String(form.get("replacementNote") ?? "").trim();
    // A note on a replacement is welcome but optional (2026-11-19): every
    // version is kept, so the file itself is the record of what changed.
    if (note.length > 1000)
      throw new DocumentStorageError("Keep the replacement note to 1000 characters or fewer.");
    const operationId = String(form.get("operationId") ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId))
      throw new DocumentStorageError("Reload the upload form before retrying.");
    const existingOperation = await prisma.documentVersion.findUnique({
      where: { operationId },
      include: { document: { include: { project: true } } },
    });
    if (existingOperation) {
      if (existingOperation.document.project.deletedAt)
        throw new ProjectUnavailableError("This project is no longer available. Reload the project list.");
      if (!documentId && (existingOperation.document.title !== title || existingOperation.sha256 !== createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex")))
        throw new DocumentStorageError("This upload reference belongs to different content. Select the file again to start a new upload.");
      if (
        existingOperation.uploadedById !== user.id ||
        (projectId && existingOperation.document.projectId !== projectId) ||
        (!projectId && !(await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM projects WHERE id=${existingOperation.document.projectId} AND twd_project_title(name)=twd_project_title(${projectTitle})`).length) ||
        (documentId && existingOperation.documentId !== documentId)
      )
        throw new DocumentStorageError(
          "This upload reference is already in use.",
        );
      if (existingOperation.state === "READY") refresh(existingOperation.document.projectId, existingOperation.documentId);
      return {
        ok: existingOperation.state === "READY",
        formError:
          existingOperation.state === "READY"
            ? undefined
            : "This upload is awaiting reconciliation. Inspect its document details before starting another upload.",
        message:
          existingOperation.state === "READY"
            ? "Document already saved."
            : undefined,
      };
    }
    const readiness = await uploadReadiness();
    if (!readiness.ready) throw new DocumentStorageError(readiness.message);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const inspected = await inspectUpload(bytes, file.name, file.type);
    if (!documentId) {
      const result = await uploadByTitle({ projectTitle, scopedProjectId: projectId || undefined, title, operationId, user, bytes, inspected, description: manualDescription });
      refresh(result.projectId, result.documentId);
      scheduleDescriptions();
      return { ok: true, message: `${result.created ? "Project created. " : ""}File saved.${savedDescriptionNote(manualDescription, inspected.mimeType)}` };
    }
    const version = await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const project = await tx.project.findUniqueOrThrow({
        where: { id: projectId },
      });
      const locked = readOnlyReason(project.status);
      if (locked) throw new DocumentStorageError(locked);
      let doc;
      if (documentId) {
        doc = await tx.document.findFirst({
          where: { id: documentId, projectId, deletedAt: null },
        });
        if (!doc)
          throw new DocumentStorageError("This file is no longer available.");
        if (doc.currentVersionNo !== Number(form.get("expectedVersion")))
          throw new DocumentStorageError(
            "This file changed a moment ago. Reload, then replace it again.",
          );
        if (
          await tx.documentVersion.count({
            where: { documentId, state: { in: ["PENDING", "QUARANTINED"] } },
          })
        )
          throw new DocumentStorageError(
            "Resolve the outstanding upload before replacing this document.",
          );
      } else {
        doc = await tx.document.create({
          data: { projectId, title },
        });
      }
      const last = await tx.documentVersion.findFirst({
        where: { documentId: doc.id },
        orderBy: { versionNo: "desc" },
      });
      const id = randomUUID();
      return tx.documentVersion.create({
        data: {
          id,
          documentId: doc.id,
          versionNo: (last?.versionNo ?? 0) + 1,
          filename: inspected.filename,
          storageKey: `Projects/${projectId}/${fileTypeFolder(inspected.mimeType)}/${doc.id}/${id}${inspected.extension}`,
          mimeType: inspected.mimeType,
          fileSize: inspected.fileSize,
          sha256: inspected.sha256,
          uploadedById: user.id,
          replacementNote: note || null,
          operationId,
          description: manualDescription || null,
          descriptionState: manualDescription ? "MANUAL" : canDescribe(inspected.mimeType) ? "PENDING" : "UNAVAILABLE",
          descriptionSource: manualDescription ? "User supplied" : null,
          descriptionUpdatedAt: manualDescription ? new Date() : null,
        },
      });
    });
    versionId = version.id;
    const staging = await stageFile(version.id, bytes);
    await scanStagedFile(staging);
    await openStoredFile(staging, inspected.fileSize, inspected.sha256);
    await finalizeFile(staging, version.storageKey);
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const doc = await tx.document.findUniqueOrThrow({
        where: { id: version.documentId },
        include: { project: true },
      });
      if (doc.deletedAt || readOnlyReason(doc.project.status))
        throw new DocumentStorageError(
          "The project or document changed during upload. The staged version requires reconciliation.",
        );
      await tx.documentVersion.update({
        where: { id: version.id },
        data: { state: "READY" },
      });
      await tx.document.update({
        where: { id: doc.id },
        data: { currentVersionNo: version.versionNo },
      });
      await tx.activityLog.create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Document",
          entityId: doc.id,
          action: documentId ? "DOCUMENT_REPLACED" : "DOCUMENT_UPLOADED",
          details: {
            projectId,
            versionId: version.id,
            versionNo: version.versionNo,
            filename: inspected.filename,
            sha256: inspected.sha256,
            replacementNote: note,
            previousVersion: doc.currentVersionNo,
            descriptionMode: manualDescription ? "MANUAL" : "AUTOMATIC",
          },
        },
      });
    });
    refresh(projectId, version.documentId);
    scheduleDescriptions();
    return { ok: true, message: `File saved.${savedDescriptionNote(manualDescription, inspected.mimeType)}` };
  } catch (error) {
    if (versionId)
      await prisma.documentVersion
        .updateMany({
          where: { id: versionId, state: "PENDING" },
          data: {
            state: "QUARANTINED",
            failureReason:
              "Upload interrupted or validation/scanning failed. Administrator reconciliation required.",
          },
        })
        .catch((err) =>
          console.error(
            "[documents] pending upload requires reconciliation",
            err,
          ),
        );
    revalidatePath("/documents");
    return failure(error);
  } finally {
    activeUploads--;
  }
}

export async function manageDocument(
  id: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...ADMIN_ROLES);
  try {
    const action = String(form.get("intent") ?? "");
    let nextCategory: DocumentCategory | undefined;
    const ref = await prisma.document.findUniqueOrThrow({ where: { id } });
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, ref.projectId);
      const doc = await tx.document.findUniqueOrThrow({
        where: { id },
        include: { project: true },
      });
      const locked = readOnlyReason(doc.project.status);
      if (locked) throw new DocumentStorageError(locked);
      if (action === "delete" || action === "restore") {
        if (Boolean(doc.deletedAt) === (action === "delete"))
          throw new DocumentStorageError(
            "This file changed a moment ago. Reload, then try again.",
          );
        await tx.document.update({
          where: { id },
          data: {
            deletedAt: action === "delete" ? new Date() : null,
            deletedById: action === "delete" ? user.id : null,
          },
        });
      } else if (action === "edit") {
        const title = String(form.get("title") ?? "").trim();
        if (!title || title.length > 180 || doc.deletedAt)
          throw new DocumentStorageError(
            "Enter a title of at most 180 characters.",
          );
        // Category is optional on the form; an absent field keeps the current one.
        const rawCategory = form.get("category");
        const category = rawCategory === null ? doc.category : documentCategory(String(rawCategory));
        if (!category) throw new DocumentStorageError("Choose one of the listed categories.");
        nextCategory = category;
        await tx.document.update({ where: { id }, data: { title, category } });
      } else throw new DocumentStorageError("Unknown document operation.");
      await tx.activityLog.create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Document",
          entityId: id,
          action:
            action === "delete"
              ? "DOCUMENT_DELETED"
              : action === "restore"
                ? "DOCUMENT_RESTORED"
                : "DOCUMENT_UPDATED",
          details: {
            projectId: ref.projectId,
            before: { title: doc.title, category: doc.category },
            after: {
              title: String(form.get("title") ?? doc.title),
              category: nextCategory ?? doc.category,
            },
          },
        },
      });
    });
    refresh(ref.projectId, id);
    return { ok: true, message: "Document updated." };
  } catch (error) {
    return failure(error);
  }
}


/** Both authorized uploading roles may curate a version description; content identity stays immutable. */
export async function editDocumentDescription(
  id: string, versionId: string, _prev: ActionState, form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...DOCUMENT_UPLOAD_ROLES);
  try {
    const description = String(form.get("description") ?? "").trim();
    const revision = Number(form.get("descriptionRevision"));
    const intent = String(form.get("intent") ?? "save");
    if (!Number.isSafeInteger(revision) || revision < 0 || !["save", "retry"].includes(intent) || (intent === "save" && (!description || description.length > 2000)))
      throw new DocumentStorageError("Enter a description of 1–2000 characters, then save.");
    const ref = await prisma.document.findUniqueOrThrow({ where: { id } });
    await prisma.$transaction(async tx => {
      await lockProject(tx, ref.projectId);
      const doc = await tx.document.findUniqueOrThrow({ where: { id }, include: { project: true } });
      const locked = readOnlyReason(doc.project.status);
      if (locked) throw new DocumentStorageError(locked);
      if (doc.deletedAt) throw new DocumentStorageError("Restore this document before editing descriptions.");
      const version = await tx.documentVersion.findFirst({ where: { id: versionId, documentId: id, state: "READY" } });
      if (!version) throw new DocumentStorageError("This version is unavailable.");
      if (intent === "retry" && (version.backend !== "LOCAL" || version.descriptionState === "MANUAL")) throw new DocumentStorageError("A manual description is retained. Automatic retry is available for local versions without a manual description.");
      const changed = await tx.documentVersion.updateMany({ where: { id: versionId, documentId: id, state: "READY", descriptionRevision: revision }, data: {
        ...(intent === "save" ? { description, descriptionState: "MANUAL", descriptionSource: "User edited" } : { descriptionState: "PENDING" }),
        descriptionError: null, descriptionJobToken: null, descriptionStartedAt: null, descriptionUpdatedAt: new Date(), descriptionRevision: { increment: 1 },
      } });
      if (!changed.count) throw new DocumentStorageError("This description changed. Reload before saving so another edit is preserved.");
      await tx.activityLog.create({ data: { userId: user.id, orgId: user.orgId, entityType: "Document", entityId: id, action: intent === "save" ? "DOCUMENT_DESCRIPTION_EDITED" : "DOCUMENT_DESCRIPTION_REQUESTED", details: { projectId: ref.projectId, versionId, before: version.description, after: intent === "save" ? description : version.description } } });
    });
    refresh(ref.projectId, id);
    if (intent === "retry") scheduleDescriptions();
    return { ok: true, message: intent === "save" ? "Description saved." : "Description queued. Refresh shortly to see the result." };
  } catch (error) { return failure(error); }
}
