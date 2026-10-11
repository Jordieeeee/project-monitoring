import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDetail } from "../queries";
const mocks = vi.hoisted(() => ({ actor: vi.fn(), personnel: vi.fn(), milestones: vi.fn(), duplicateProject: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.actor }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findMany: mocks.personnel }, projectMilestone: { findMany: mocks.milestones }, project: { findUniqueOrThrow: mocks.duplicateProject },
} }));
vi.mock("@/lib/server/projects/internal-actions", () => ({ saveProjectMetadata: vi.fn(), saveMilestone: vi.fn(), changeCompletion: vi.fn() }));
import { InternalProjectPanel } from "@/app/(app)/projects/_components/internal-project-panel";
const project = { id: "project-a", status: "ONGOING", description: "Retained description", responsible: { name: "Existing owner" }, responsibleId: "owner-a" } as ProjectDetail;
beforeEach(() => {
  vi.clearAllMocks(); mocks.actor.mockResolvedValue({ role: "ADMIN" });
  mocks.personnel.mockResolvedValue([{ id: "owner-a", name: "Existing owner" }]);
  mocks.milestones.mockResolvedValue([{ id: "milestone-a", title: "Commissioning", dueDate: new Date("2026-12-01"), completedAt: null, responsibleId: "owner-a", responsible: { name: "Existing owner" } }]);
});
describe("project workspace maintenance reads", () => {
  it("reuses authorized project details and keeps milestone owners without a duplicate project read", async () => {
    expect(await InternalProjectPanel({ project })).toBeTruthy();
    expect(mocks.duplicateProject).not.toHaveBeenCalled();
    expect(mocks.milestones).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: "project-a" }, select: expect.objectContaining({ responsibleId: true, responsible: { select: { name: true } } }) }));
    expect(mocks.personnel).toHaveBeenCalledOnce();
  });
  it.each(["GM", "ADMIN"])("skips editable personnel choices for %s on archived records", async role => {
    mocks.actor.mockResolvedValue({ role });
    await InternalProjectPanel({ project: { ...project, status: "ARCHIVED" } });
    expect(mocks.personnel).not.toHaveBeenCalled();
    expect(mocks.milestones).toHaveBeenCalledOnce();
  });
  it("does not load editing choices for GM on active projects", async () => {
    mocks.actor.mockResolvedValue({ role: "GM" });
    await InternalProjectPanel({ project });
    expect(mocks.personnel).not.toHaveBeenCalled();
  });
  it("does no maintenance reads if authentication fails", async () => {
    mocks.actor.mockRejectedValue(new Error("Unauthorized"));
    await expect(InternalProjectPanel({ project })).rejects.toThrow("Unauthorized");
    expect(mocks.milestones).not.toHaveBeenCalled();
    expect(mocks.personnel).not.toHaveBeenCalled();
  });
});
