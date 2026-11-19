import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), transaction: vi.fn(), raw: vi.fn(), read: vi.fn(), update: vi.fn(), audit: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
const navigation = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => navigation);
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
import { deleteProject, restoreDeletedProject } from "../trash-actions";
import { lockProject } from "@/lib/server/project-lock";
import type { Prisma } from "@prisma/client";
const tx = { $queryRaw: mocks.raw, project: { findUniqueOrThrow: mocks.read, update: mocks.update }, activityLog: { create: mocks.audit } };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: "admin", orgId: "twd", role: "ADMIN" });
  mocks.raw.mockResolvedValue([{ id: "p", deletedAt: null }]);
  mocks.read.mockResolvedValue({ id: "p", name: "Project", status: "ONGOING", deletedAt: null });
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(tx));
  mocks.update.mockResolvedValue({}); mocks.audit.mockResolvedValue({});
});
describe("recoverable project deletion", () => {
  it("leaves the project's own page for Project trash, but only on success and only to that fixed place", async () => {
    const form = new FormData(); form.set("from", "project-page");
    await deleteProject("p", { ok: false }, form);
    expect(navigation.redirect).toHaveBeenCalledWith("/projects?trash=1");
    navigation.redirect.mockClear();
    await deleteProject("p", { ok: false }, new FormData());
    expect(navigation.redirect).not.toHaveBeenCalled();
    mocks.transaction.mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await deleteProject("p", { ok: false }, form)).ok).toBe(false);
    expect(navigation.redirect).not.toHaveBeenCalled();
  });
  it.each(["GM", "SLW_SUBMITTER", "TWD_VIEWER"])("rejects %s before any database action", async role => {
    mocks.user.mockResolvedValue({ role });
    for (const action of [deleteProject, restoreDeletedProject])
      await expect(action("p", { ok: false }, new FormData())).rejects.toThrow("Forbidden");
    expect(mocks.transaction).not.toHaveBeenCalled(); expect(mocks.raw).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated requests before reading project identity", async () => {
    mocks.user.mockRejectedValue(new Error("Unauthorized"));
    await expect(deleteProject("p", { ok: false }, new FormData())).rejects.toThrow("Unauthorized");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it.each(["ONGOING", "COMPLETED", "ARCHIVED"])("retains %s state and all related records while auditing the Admin", async status => {
    mocks.read.mockResolvedValue({ id: "p", name: "Project", status, deletedAt: null });
    expect((await deleteProject("p", { ok: false }, new FormData())).ok).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "p" }, data: { deletedAt: expect.any(Date), deletedById: "admin" } });
    expect(mocks.audit).toHaveBeenCalledWith({ data: { userId: "admin", orgId: "twd", entityType: "Project", entityId: "p", action: "PROJECT_DELETED", details: { name: "Project", status, recoverable: true } } });
    expect(mocks.refresh).toHaveBeenCalledWith("/documents"); expect(mocks.refresh).toHaveBeenCalledWith("/dashboard");
  });
  it("restores only deletion markers, preserving archived/completed state", async () => {
    mocks.raw.mockResolvedValue([{ id: "p", deletedAt: new Date() }]);
    mocks.read.mockResolvedValue({ id: "p", name: "Project", status: "ARCHIVED", deletedAt: new Date() });
    expect((await restoreDeletedProject("p", { ok: false }, new FormData())).ok).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "p" }, data: { deletedAt: null, deletedById: null } });
    expect(mocks.audit.mock.calls[0][0].data.action).toBe("PROJECT_RESTORED_FROM_TRASH");
  });
  it.each([true, false])("makes repeated requests idempotent (deleted=%s)", async deleted => {
    mocks.read.mockResolvedValue({ deletedAt: deleted ? new Date() : null });
    await (deleted ? deleteProject : restoreDeletedProject)("p", { ok: false }, new FormData());
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("does not write audit or project changes for a missing ID", async () => {
    mocks.raw.mockResolvedValue([]);
    const state = await deleteProject("missing", { ok: false }, new FormData());
    expect(state.ok).toBe(false); expect(state.formError).toContain("not found");
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("fails the operation when its atomic audit transaction fails", async () => {
    mocks.audit.mockRejectedValue(new Error("audit unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await deleteProject("p", { ok: false }, new FormData())).ok).toBe(false);
    expect(mocks.refresh).not.toHaveBeenCalled(); log.mockRestore();
  });
  it("the common row lock blocks uploads, replacements, metadata and lifecycle changes after deletion", async () => {
    mocks.raw.mockResolvedValue([{ id: "p", deletedAt: new Date() }]);
    await expect(lockProject(tx as unknown as Prisma.TransactionClient, "p")).rejects.toThrow("Project Trash");
    expect(mocks.raw.mock.calls[0][0].join("")).toContain('"deletedAt"');
    expect(mocks.raw.mock.calls[0][0].join("")).toContain("FOR UPDATE");
  });
});
