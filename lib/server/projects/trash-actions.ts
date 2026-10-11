"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";
import type { ActionState } from "@/lib/types/forms";

async function setDeleted(id: string, deleted: boolean): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, "ADMIN");
  try {
    await prisma.$transaction(async tx => {
      // The same lock used by uploads and lifecycle changes serializes these actions.
      await lockProject(tx, id, { allowDeleted: true });
      const project = await tx.project.findUniqueOrThrow({ where: { id } });
      if (Boolean(project.deletedAt) === deleted) return; // Retry without duplicate audit entries.
      await tx.project.update({ where: { id }, data: {
        deletedAt: deleted ? new Date() : null,
        deletedById: deleted ? user.id : null,
      } });
      await tx.activityLog.create({ data: {
        userId: user.id, orgId: user.orgId, entityType: "Project", entityId: id,
        action: deleted ? "PROJECT_DELETED" : "PROJECT_RESTORED_FROM_TRASH",
        details: { name: project.name, status: project.status, recoverable: true },
      } });
    });
  } catch (error) {
    if (error instanceof ProjectUnavailableError) return { ok: false, formError: error.message };
    console.error("[projects] trash operation failed", error);
    return { ok: false, formError: "The project could not be updated. Reload the list and try again." };
  }
  for (const path of ["/projects", "/documents", "/dashboard", `/projects/${id}`, `/dashboard/${id}`, "/history"])
    revalidatePath(path);
  return { ok: true, message: deleted ? "Project moved to Trash." : "Project restored." };
}

export async function deleteProject(id: string, _state: ActionState, _form: FormData): Promise<ActionState> {
  return setDeleted(id, true);
}

export async function restoreDeletedProject(id: string, _state: ActionState, _form: FormData): Promise<ActionState> {
  return setDeleted(id, false);
}
