"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { lockProject, ProjectUnavailableError } from "@/lib/server/project-lock";
import { toUtcDate } from "@/lib/periods";
import type { ActionState } from "@/lib/types/forms";
import { ADMIN_ROLES, INTERNAL_ROLES } from "@/lib/internal-access";
class ProjectRuleError extends Error {}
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
  const responsibleId = String(form.get("responsibleId") ?? "") || null;
  if (description.length > 4000)
    return {
      ok: false,
      formError: "Description must be 4000 characters or fewer.",
    };
  try {
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, id);
      const project = await tx.project.findUniqueOrThrow({ where: { id } });
      if (project.status === "ARCHIVED")
        throw new ProjectRuleError(
          "Restore the archived project before editing.",
        );
      if (
        responsibleId &&
        !(await tx.user.findFirst({
          where: {
            id: responsibleId,
            status: "ACTIVE",
            role: { in: [...INTERNAL_ROLES] },
            org: { type: "TWD" },
          },
        }))
      )
        throw new ProjectRuleError("Choose active TWD personnel.");
      await tx.project.update({
        where: { id },
        data: { description: description || null, responsibleId },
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
            responsibleId: { from: project.responsibleId, to: responsibleId },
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
export async function saveMilestone(
  projectId: string,
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  assertRole(user, ...ADMIN_ROLES);
  const milestoneId = String(form.get("milestoneId") ?? "");
  const title = String(form.get("title") ?? "").trim();
  const dueDate = toUtcDate(String(form.get("dueDate") ?? ""));
  const responsibleId = String(form.get("responsibleId") ?? "") || null;
  if (title.length < 3 || title.length > 200 || !dueDate)
    return {
      ok: false,
      formError:
        "Enter a milestone title (3–200 characters) and a valid due date.",
    };
  try {
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const project = await tx.project.findUniqueOrThrow({
        where: { id: projectId },
      });
      if (project.status !== "ONGOING")
        throw new ProjectRuleError(
          "Reopen this project before changing milestones.",
        );
      if (
        responsibleId &&
        !(await tx.user.findFirst({
          where: {
            id: responsibleId,
            status: "ACTIVE",
            role: { in: [...INTERNAL_ROLES] },
            org: { type: "TWD" },
          },
        }))
      )
        throw new ProjectRuleError("Choose active TWD personnel.");
      const before = milestoneId
        ? await tx.projectMilestone.findFirst({
            where: { id: milestoneId, projectId },
          })
        : null;
      if (milestoneId && !before)
        throw new ProjectRuleError("This milestone no longer exists.");
      const completedAt =
        form.get("completed") === "on"
          ? (before?.completedAt ?? new Date())
          : null;
      const data = { title, dueDate, responsibleId, completedAt };
      const milestone = before
        ? await tx.projectMilestone.update({ where: { id: before.id }, data })
        : await tx.projectMilestone.create({ data: { projectId, ...data } });
      await tx.activityLog.create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Project",
          entityId: projectId,
          action: before ? "MILESTONE_UPDATED" : "MILESTONE_CREATED",
          details: {
            milestoneId: milestone.id,
            title,
            dueDate: dueDate.toISOString(),
            responsibleId,
            completedAt: completedAt?.toISOString() ?? null,
            before: before
              ? {
                  title: before.title,
                  dueDate: before.dueDate.toISOString(),
                  completedAt: before.completedAt?.toISOString() ?? null,
                  responsibleId: before.responsibleId,
                }
              : null,
          },
        },
      });
    });
    refresh(projectId);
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
  const intent = String(form.get("intent") ?? "");
  const reason = String(form.get("reason") ?? "").trim();
  if (
    !["complete", "reopen"].includes(intent) ||
    reason.length < 3 ||
    reason.length > 1000
  )
    return {
      ok: false,
      formError: "Provide a completion/reopening reason (3–1000 characters).",
    };
  try {
    await prisma.$transaction(async (tx) => {
      await lockProject(tx, id);
      const project = await tx.project.findUniqueOrThrow({ where: { id } });
      if (project.status !== (intent === "complete" ? "ONGOING" : "COMPLETED"))
        throw new ProjectRuleError(
          "The project lifecycle changed. Reload its details.",
        );
      if (intent === "complete") {
        if (
          await tx.projectMilestone.count({
            where: { projectId: id, completedAt: null },
          })
        )
          throw new ProjectRuleError(
            "Complete outstanding milestones before completing the project.",
          );
      }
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
          details: { status: { from: project.status, to: next }, reason },
        },
      });
    });
    refresh(id);
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}
