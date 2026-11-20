import { beforeEach, describe, expect, it, vi } from "vitest";
const { user, tx } = vi.hoisted(() => ({
  user: { id: "admin", orgId: "twd", role: "ADMIN" },
  tx: {
    $queryRaw: vi.fn().mockResolvedValue([{ id: "p" }]),
    project: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
    progressReport: { findFirst: vi.fn(), count: vi.fn() },
    projectMilestone: {
      count: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    user: { findFirst: vi.fn() },
    activityLog: { create: vi.fn() },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => user }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { changeCompletion, saveProjectMetadata } from "../internal-actions";
function form() {
  const data = new FormData();
  data.set("intent", "complete");
  return data;
}
beforeEach(() => {
  vi.clearAllMocks();
  user.role = "ADMIN";
  tx.project.findUniqueOrThrow.mockResolvedValue({ status: "ONGOING" });
  tx.progressReport.findFirst.mockResolvedValue({
    actualPercentage: { toString: () => "100" },
  });
  tx.progressReport.count.mockResolvedValue(0);
  tx.projectMilestone.count.mockResolvedValue(0);
});
describe("internal project lifecycle", () => {
  it.each(["GM", "SLW_SUBMITTER", "TWD_VIEWER"])(
    "denies %s completion",
    async (role) => {
      user.role = role;
      await expect(
        changeCompletion("p", { ok: false }, form()),
      ).rejects.toThrow("Forbidden");
      expect(tx.project.update).not.toHaveBeenCalled();
    },
  );
  it("completes independently of historical percentages", async () => {
    tx.progressReport.findFirst.mockResolvedValue({ actualPercentage: { toString: () => "99" } });
    expect((await changeCompletion("p", { ok: false }, form())).ok).toBe(true);
    expect(tx.progressReport.findFirst).not.toHaveBeenCalled();
  });
  it("no longer waits on retired milestones", async () => {
    tx.projectMilestone.count.mockResolvedValue(1);
    expect((await changeCompletion("p", { ok: false }, form())).ok).toBe(true);
    expect(tx.projectMilestone.count).not.toHaveBeenCalled();
  });
  it("preserves retired drafts without requiring publication", async () => {
    tx.progressReport.count.mockResolvedValue(1);
    expect((await changeCompletion("p", { ok: false }, form())).ok).toBe(true);
    expect(tx.progressReport.count).not.toHaveBeenCalled();
  });
  it("completes with a date and audit without changing reports", async () => {
    expect((await changeCompletion("p", { ok: false }, form())).ok).toBe(true);
    expect(tx.project.update).toHaveBeenCalledWith({
      where: { id: "p" },
      data: { status: "COMPLETED", completedAt: expect.any(Date) },
    });
    expect(tx.activityLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "PROJECT_COMPLETED" }),
      }),
    );
  });
  it("refuses archived project edits", async () => {
    tx.project.findUniqueOrThrow.mockResolvedValue({ status: "ARCHIVED" });
    expect((await changeCompletion("p", { ok: false }, form())).ok).toBe(false);
    expect(tx.project.update).not.toHaveBeenCalled();
  });
  it("edits the description only and leaves the retired owner untouched", async () => {
    tx.project.findUniqueOrThrow.mockResolvedValue({ status: "ONGOING", description: "old", responsibleId: "owner-a" });
    const data = new FormData();
    data.set("description", "  new text  ");
    data.set("responsibleId", "someone-else");
    expect((await saveProjectMetadata("p", { ok: false }, data)).ok).toBe(true);
    expect(tx.project.update).toHaveBeenCalledWith({ where: { id: "p" }, data: { description: "new text" } });
    expect(tx.user.findFirst).not.toHaveBeenCalled();
  });
  it("records nothing when the description is saved unchanged", async () => {
    tx.project.findUniqueOrThrow.mockResolvedValue({ status: "ONGOING", description: "testing" });
    const data = new FormData();
    data.set("description", " testing ");
    expect((await saveProjectMetadata("p", { ok: false }, data)).ok).toBe(true);
    expect(tx.project.update).not.toHaveBeenCalled();
    expect(tx.activityLog.create).not.toHaveBeenCalled();
  });
  it("refuses a description edit on a completed project until it is reopened", async () => {
    tx.project.findUniqueOrThrow.mockResolvedValue({ status: "COMPLETED", description: "old" });
    const data = new FormData();
    data.set("description", "new text");
    const result = await saveProjectMetadata("p", { ok: false }, data);
    expect(result.ok).toBe(false);
    expect(result.formError).toContain("Reopen it");
    expect(tx.project.update).not.toHaveBeenCalled();
  });
  it("still reopens a completed project", async () => {
    tx.project.findUniqueOrThrow.mockResolvedValue({ status: "COMPLETED" });
    const data = new FormData();
    data.set("intent", "reopen");
    expect((await changeCompletion("p", { ok: false }, data)).ok).toBe(true);
    expect(tx.project.update).toHaveBeenCalledWith({ where: { id: "p" }, data: { status: "ONGOING", completedAt: null } });
  });
});
