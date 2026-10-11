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
import { changeCompletion, saveMilestone } from "../internal-actions";
function form() {
  const data = new FormData();
  data.set("intent", "complete");
  data.set("reason", "All project work completed");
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
  it("requires completed milestones", async () => {
    tx.projectMilestone.count.mockResolvedValue(1);
    expect(
      (await changeCompletion("p", { ok: false }, form())).formError,
    ).toMatch(/milestones/);
    expect(tx.project.update).not.toHaveBeenCalled();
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
  it("validates milestone dates before a transaction", async () => {
    const data = new FormData();
    data.set("title", "Milestone");
    data.set("dueDate", "2026-02-30");
    expect((await saveMilestone("p", { ok: false }, data)).ok).toBe(false);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
