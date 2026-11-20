import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  raw: vi.fn(), transaction: vi.fn(), projectCreate: vi.fn(), projectRead: vi.fn(),
  docCreate: vi.fn(), versionCreate: vi.fn(), existing: vi.fn(), publish: vi.fn(), audit: vi.fn(),
  stage: vi.fn(), scan: vi.fn(), verify: vi.fn(), finalize: vi.fn(), discard: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("../storage", () => ({
  DocumentStorageError: class extends Error {}, stageFile: mocks.stage, scanStagedFile: mocks.scan,
  openStoredFile: mocks.verify, finalizeFile: mocks.finalize, discardStagedFile: mocks.discard,
}));
import { uploadByTitle } from "../title-upload";
const input = {
  projectTitle: "Balete water line", title: "October report", operationId: "operation",
  user: { id: "admin", orgId: "twd" }, bytes: new Uint8Array([1]), description: "",
  inspected: { filename: "report.pdf", mimeType: "application/pdf", extension: ".pdf", fileSize: 1, sha256: "a".repeat(64) },
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.raw.mockImplementation(async (sql: TemplateStringsArray) => sql.join("").includes("ORDER BY id LIMIT 2") ? [] : [{ id: "project" }]);
  mocks.projectCreate.mockResolvedValue({ id: "new-project" }); mocks.projectRead.mockResolvedValue({ id: "project", status: "ONGOING" });
  mocks.docCreate.mockResolvedValue({ id: "document" }); mocks.existing.mockResolvedValue(null);
  mocks.stage.mockResolvedValue("Staging/new-version.part"); mocks.scan.mockResolvedValue(undefined);
  mocks.verify.mockResolvedValue(new Uint8Array([1])); mocks.finalize.mockResolvedValue(undefined); mocks.discard.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({
    $queryRaw: mocks.raw, project: { create: mocks.projectCreate, findUniqueOrThrow: mocks.projectRead },
    document: { create: mocks.docCreate, update: mocks.publish }, documentVersion: { create: mocks.versionCreate, findUnique: mocks.existing },
    activityLog: { create: mocks.audit },
  }));
});
describe("transactional title uploads", () => {
  it("creates title-only project after scanning and audits both records", async () => {
    expect(await uploadByTitle(input)).toMatchObject({ projectId: "new-project", created: true });
    expect(mocks.projectCreate).toHaveBeenCalledWith({ data: { name: input.projectTitle, createdById: "admin" } });
    expect(mocks.transaction.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.scan.mock.invocationCallOrder[0]);
    expect(mocks.versionCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ state: "READY", descriptionState: "PENDING", mimeType: "application/pdf" }) }));
    expect(mocks.audit.mock.calls.map(call => call[0].data.action)).toEqual(["PROJECT_CREATED", "DOCUMENT_UPLOADED"]);
    expect(mocks.finalize.mock.invocationCallOrder[0]).toBeLessThan(mocks.publish.mock.invocationCallOrder[0]);
  });
  it("uses the exact database-normalized title and reuses one matching project", async () => {
    mocks.raw.mockResolvedValue([{ id: "project", status: "ONGOING" }]);
    expect(await uploadByTitle(input)).toMatchObject({ projectId: "project", created: false });
    expect(mocks.projectCreate).not.toHaveBeenCalled();
    const sql = mocks.raw.mock.calls.map(call => call[0].join("")).join(" ");
    expect(sql).toContain("pg_advisory_xact_lock"); expect(sql).toContain("twd_project_title(name)=twd_project_title("); expect(sql).toContain("FOR UPDATE");
  });
  it("refuses ambiguous historical titles without merging or creating records", async () => {
    mocks.raw.mockImplementation(async (sql: TemplateStringsArray) => sql.join("").includes("ORDER BY id LIMIT 2") ? [{ id: "a" }, { id: "b" }] : [{}]);
    await expect(uploadByTitle(input)).rejects.toThrow("Several projects have this exact title");
    expect(mocks.projectCreate).not.toHaveBeenCalled(); expect(mocks.docCreate).not.toHaveBeenCalled(); expect(mocks.finalize).not.toHaveBeenCalled();
  });
  it("rejects archive and rename races after obtaining the project lock", async () => {
    mocks.raw.mockResolvedValue([{ id: "project" }]); mocks.projectRead.mockResolvedValue({ status: "ARCHIVED" });
    await expect(uploadByTitle(input)).rejects.toThrow("archived"); expect(mocks.docCreate).not.toHaveBeenCalled();
    mocks.projectRead.mockResolvedValue({ status: "COMPLETED" });
    await expect(uploadByTitle(input)).rejects.toThrow("Reopen it"); expect(mocks.docCreate).not.toHaveBeenCalled();
    mocks.projectRead.mockResolvedValue({ status: "ONGOING" });
    mocks.raw.mockImplementation(async (sql: TemplateStringsArray) => sql.join("").includes("WHERE id=") && sql.join("").includes("twd_project_title(name)") ? [] : [{ id: "project" }]);
    await expect(uploadByTitle(input)).rejects.toThrow("title changed"); expect(mocks.docCreate).not.toHaveBeenCalled();
  });
  it("cleans unpublished staged bytes after scanner failure without any database writes", async () => {
    mocks.scan.mockRejectedValueOnce(new Error("Scan rejected")); await expect(uploadByTitle(input)).rejects.toThrow("Scan rejected");
    expect(mocks.transaction).not.toHaveBeenCalled(); expect(mocks.discard).toHaveBeenCalledWith("Staging/new-version.part");
  });
  it("keeps manual descriptions and prevents duplicate writes for an operation retry", async () => {
    await uploadByTitle({ ...input, description: "Verified manual description." });
    expect(mocks.versionCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ descriptionState: "MANUAL", description: "Verified manual description." }) }));
    mocks.raw.mockResolvedValue([{ id: "project" }]);
    mocks.existing.mockResolvedValue({ documentId: "saved-document", document: { projectId: "project", title: input.title }, uploadedById: "admin", sha256: input.inspected.sha256, state: "READY" });
    mocks.docCreate.mockClear();
    expect(await uploadByTitle(input)).toMatchObject({ documentId: "saved-document", created: false }); expect(mocks.docCreate).not.toHaveBeenCalled();
  });
});

it("does not recreate or attach files to a title reserved by a deleted project", async () => {
  mocks.raw.mockImplementation(async (sql: TemplateStringsArray) => {
    if (sql.join("").includes("ORDER BY id LIMIT 2")) return [{ id: "project", status: "ONGOING" }];
    if (sql.join("").includes("FOR UPDATE")) return [{ id: "project", deletedAt: new Date() }];
    return [{ id: "project" }];
  });
  await expect(uploadByTitle(input)).rejects.toThrow("no longer available");
  expect(mocks.projectCreate).not.toHaveBeenCalled(); expect(mocks.docCreate).not.toHaveBeenCalled();
  expect(mocks.finalize).not.toHaveBeenCalled(); expect(mocks.discard).toHaveBeenCalledWith("Staging/new-version.part");
});
