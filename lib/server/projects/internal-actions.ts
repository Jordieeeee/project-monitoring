"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";
import type { ActionState } from "@/lib/types/forms";
import { ADMIN_ROLES } from "@/lib/internal-access";
import { readOnlyReason } from "@/lib/project-lifecycle";

import { PROJECT_DESCRIPTION_MAX } from "@/lib/constants";class ProjectRuleError extends Error {}
function fail(error: unknown): ActionState {
  if (error instanceof ProjectRuleError || error instanceof ProjectUnavailableError)
    return { ok: false, formError: error.message };
  console.error("[projects] internal operation failed", error);
  return {
    ok: false,
    formError: "The project could not be updated. Reload and try again.",
  };
}
function refresh(id: string) {
  for (const page of [
    "/projects",
    `/projects/${id}`,
    "/dashboard",
    `/dashboard/${id}`,
    "/documents",
  ])
    revalidatePath(page);
}
export async function saveProjectMetadata(
  id: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...ADMIN_ROLES);
  const description = String(form.get("description") ?? "").trim();
  if (description.length > PROJECT_DESCRIPTION_MAX)
    return {
      ok: false,
      formError: `Keep the description to ${PROJECT_DESCRIPTION_MAX.toLocaleString("en-US")} characters or fewer.`,
    };
  try {
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, id);
      const project = await tx.project.findUniqueOrThrow({ where: { id } });
      const locked = readOnlyReason(project.status);
      if (locked) throw new ProjectRuleError(locked);
      // Saving without a change is not a change: no update, no audit row
      // (it used to log "description: testing → testing").
      if ((project.description ?? null) === (description || null)) return;
      await tx.project.update({
        where: { id },
        data: { description: description || null },
      });
      await tx.activityLog.create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Project",
          entityId: id,
          action: "PROJECT_UPDATED",
          details: {
            description: { from: project.description, to: description || null },
          },
        },
      });
    });
    refresh(id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}
export async function changeCompletion(
  id: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...ADMIN_ROLES);
  // No note is asked for (the user's call, 2026-11-20): nothing ever displayed
  // it, and the audit row below already records who, when and the change.
  const intent = String(form.get("intent") ?? "");
  if (!["complete", "reopen"].includes(intent))
    return { ok: false, formError: "The project could not be updated." };
  try {
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, id);
      const project = await tx.project.findUniqueOrThrow({ where: { id } });
      if (project.status !== (intent === "complete" ? "ONGOING" : "COMPLETED"))
        throw new ProjectRuleError(
          "The project lifecycle changed. Reload its details.",
        );
      // Milestones were retired from the UI on 2026-11-20; old rows no longer
      // gate completion, since nobody could see or close them any more.
      const next = intent === "complete" ? "COMPLETED" : "ONGOING";
      await tx.project.update({
        where: { id },
        data: {
          status: next,
          completedAt: intent === "complete" ? new Date() : null,
        },
      });
      await tx.activityLog.create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Project",
          entityId: id,
          action:
            intent === "complete" ? "PROJECT_COMPLETED" : "PROJECT_REOPENED",
          details: { status: { from: project.status, to: next } },
        },
      });
    });
    refresh(id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}
