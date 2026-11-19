import { beforeEach, describe, expect, it, vi } from "vitest";
const { user, tx, version, doc, files, existing } = vi.hoisted(() => {
  const doc = {
    id: "document",
    projectId: "project",
    currentVersionNo: 1,
    deletedAt: null as Date | null,
    title: "Plan",
    category: "PLANS",
    project: { status: "ONGOING" },
  };
  const version = {
    id: "version",
    documentId: "document",
    versionNo: 2,
    storageKey: "Projects/project/Plans/document/version.pdf",
    uploadedById: "admin",
    state: "READY",
    sha256: "a".repeat(64),
    document: doc,
  };
  return {
    doc,
    version,
    user: { role: "ADMIN", id: "admin", orgId: "twd" },
    existing: vi.fn().mockResolvedValue(null),
    files: {
      inspect: vi.fn(),
      stage: vi.fn(),
      scan: vi.fn(),
      finalize: vi.fn(),
      readiness: vi.fn(),
      verify: vi.fn(),
    },
    tx: {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "project" }]),
      project: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ status: "ONGOING" }),
      },
      document: {
        findFirst: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      documentVersion: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
      },
      progressReport: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
      reportDocument: { deleteMany: vi.fn(), upsert: vi.fn() },
      activityLog: { create: vi.fn() },
    },
  };
});
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => user }));
vi.mock("../descriptions", () => ({ scheduleDescriptions: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    documentVersion: {
      findUnique: existing,
      update: tx.documentVersion.update,
      updateMany: tx.documentVersion.updateMany,
    },
    document: { findUniqueOrThrow: async () => doc },
    progressReport: {
      findUniqueOrThrow: async () => ({ projectId: "project" }),
    },
  },
}));
vi.mock("../storage", () => ({
  DocumentStorageError: class extends Error {},
  inspectUpload: (...args: unknown[]) => files.inspect(...args),
  stageFile: (...args: unknown[]) => files.stage(...args),
  scanStagedFile: (...args: unknown[]) => files.scan(...args),
  finalizeFile: (...args: unknown[]) => files.finalize(...args),
  uploadReadiness: (...args: unknown[]) => files.readiness(...args),
  openStoredFile: (...args: unknown[]) => files.verify(...args),
  discardStagedFile: vi.fn().mockResolvedValue(undefined),
}));
import {
  uploadDocument,
  manageDocument,
} from "../actions";
function upload(replacement = false) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    projectId: "project",
    projectTitle: "Project",
    title: "Plan",
    operationId: "11111111-1111-4111-8111-111111111111",
    ...(replacement
      ? {
          documentId: "document",
          expectedVersion: "1",
          replacementNote: "Revised drawing",
        }
      : {}),
  }))
    form.set(key, value);
  form.set(
    "file",
    new File(["%PDF-1.4"], "plan.pdf", { type: "application/pdf" }),
  );
  return form;
}
beforeEach(() => {
  vi.clearAllMocks();
  user.role = "ADMIN";
  doc.deletedAt = null;
  doc.project.status = "ONGOING";
  existing.mockResolvedValue(null);
  tx.documentVersion.findUnique.mockResolvedValue(null);
  tx.$queryRaw.mockResolvedValue([{ id: "project", status: "ONGOING" }]);
  tx.document.findFirst.mockResolvedValue(doc);
  tx.document.findUniqueOrThrow.mockResolvedValue(doc);
  tx.document.create.mockResolvedValue(doc);
  tx.documentVersion.updateMany.mockResolvedValue({ count: 1 });
  tx.documentVersion.count.mockResolvedValue(0);
  tx.documentVersion.findFirst.mockResolvedValue(null);
  tx.documentVersion.create.mockResolvedValue(version);
  tx.documentVersion.update.mockResolvedValue(version);
  tx.project.findUniqueOrThrow.mockResolvedValue({ status: "ONGOING" });
  tx.progressReport.findUniqueOrThrow.mockResolvedValue({
    origin: "TWD_INTERNAL",
    status: "DRAFT",
    project: { status: "ONGOING" },
  });
  files.inspect.mockResolvedValue({
    filename: "plan.pdf",
    extension: ".pdf",
    mimeType: "application/pdf",
    fileSize: 8,
    sha256: "a".repeat(64),
  });
  files.stage.mockResolvedValue("Staging/version.part");
  files.scan.mockResolvedValue(undefined);
  files.finalize.mockResolvedValue(undefined);
  files.readiness.mockResolvedValue({ ready: true });
  files.verify.mockResolvedValue(Buffer.from("%PDF-1.4"));
});
describe("document mutation safety", () => {
  it.each(["SLW_SUBMITTER", "TWD_VIEWER"])(
    "rejects %s upload before reading bytes or writing",
    async (role) => {
      user.role = role;
      await expect(uploadDocument({ ok: false }, upload())).rejects.toThrow(
        "Forbidden",
      );
      expect(files.inspect).not.toHaveBeenCalled();
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    },
  );
  it("queues content extraction per newly uploaded version", async () => {
    expect((await uploadDocument({ ok: false }, upload())).ok).toBe(true);
    expect(tx.documentVersion.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({descriptionState:"PENDING",description:null})}));
  });
  it("retains an uploader’s manual description and does not copy old descriptions to replacements", async () => {
    const data=upload(true);data.set("description", "Manually verified document subject and purpose.");
    expect((await uploadDocument({ ok: false }, data)).ok).toBe(true);
    expect(tx.documentVersion.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({descriptionState:"MANUAL",description:"Manually verified document subject and purpose."})}));
  });
  it("allows GM upload and records the GM as uploader", async () => {
    user.role = "GM";
    expect((await uploadDocument({ ok: false }, upload())).ok).toBe(true);
    expect(tx.documentVersion.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ uploadedById: user.id }) }));
  });
  it("keeps document management Admin-only", async () => {
    user.role = "GM";
    await expect(manageDocument("document", { ok: false }, new FormData())).rejects.toThrow("Forbidden");
  });
  it("rejects setup outages before creating database records", async () => {
    files.readiness.mockResolvedValue({ ready: false, message: "Run storage:check on the backend PC." });
    expect((await uploadDocument({ ok: false }, upload())).formError).toContain("storage:check");
    expect(tx.documentVersion.create).not.toHaveBeenCalled();
    expect(files.stage).not.toHaveBeenCalled();
  });
  it("retains the current version when staged bytes change after scanning", async () => {
    files.verify.mockRejectedValueOnce(new Error("checksum changed"));
    expect((await uploadDocument({ ok: false }, upload(true))).ok).toBe(false);
    expect(files.finalize).not.toHaveBeenCalled();
    expect(tx.document.update).not.toHaveBeenCalled();
  });
  it("reports full storage without exposing host paths or replacing the current version", async () => {
    files.stage.mockRejectedValueOnce(Object.assign(new Error("/private/backend/volume"), { code: "ENOSPC" }));
    const result = await uploadDocument({ ok: false }, upload(true));
    expect(result.formError).toContain("storage is full");
    expect(result.formError).not.toContain("/private");
    expect(tx.document.update).not.toHaveBeenCalled();
  });
  it("scans before creating project/document records and publishes atomically", async () => {
    expect((await uploadDocument({ ok: false }, upload())).ok).toBe(true);
    expect(tx.documentVersion.create.mock.invocationCallOrder[0]).toBeGreaterThan(
      files.scan.mock.invocationCallOrder[0],
    );
    expect(files.scan.mock.invocationCallOrder[0]).toBeLessThan(
      files.finalize.mock.invocationCallOrder[0],
    );
    expect(files.finalize.mock.invocationCallOrder[0]).toBeLessThan(
      tx.document.update.mock.invocationCallOrder[0],
    );
    expect(tx.document.update).toHaveBeenCalledWith({
      where: { id: "document" },
      data: { currentVersionNo: 1 },
    });
  });
  it("rejects scanning failure without creating metadata", async () => {
    files.scan.mockRejectedValue(new Error("Scanner offline"));
    expect((await uploadDocument({ ok: false }, upload())).ok).toBe(false);
    expect(files.finalize).not.toHaveBeenCalled();
    expect(tx.document.update).not.toHaveBeenCalled();
    expect(tx.documentVersion.create).not.toHaveBeenCalled();
  });
  it("quarantines a concurrent project archive after finalization", async () => {
    files.finalize.mockImplementationOnce(async () => {
      doc.project.status = "ARCHIVED";
    });
    expect((await uploadDocument({ ok: false }, upload(true))).ok).toBe(false);
    expect(tx.document.update).not.toHaveBeenCalled();
  });
  it("rejects stale replacement without creating a version", async () => {
    const form = upload(true);
    form.set("expectedVersion", "0");
    expect((await uploadDocument({ ok: false }, form)).formError).toMatch(
      /changed/,
    );
    expect(tx.documentVersion.create).not.toHaveBeenCalled();
  });
  it("blocks overlapping unresolved replacements", async () => {
    tx.documentVersion.count.mockResolvedValue(1);
    expect((await uploadDocument({ ok: false }, upload(true))).ok).toBe(false);
    expect(files.stage).not.toHaveBeenCalled();
  });
  it("repeated operation is idempotent", async () => {
    existing.mockResolvedValue(version);
    expect((await uploadDocument({ ok: false }, upload(true))).ok).toBe(true);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(files.stage).not.toHaveBeenCalled();
  });
  it("renames and re-categorizes in one audited update, and refuses an unknown category", async () => {
    const form = new FormData();
    form.set("intent", "edit"); form.set("title", "Signed contract"); form.set("category", "CONTRACTS");
    expect((await manageDocument("document", { ok: false }, form)).ok).toBe(true);
    expect(tx.document.update).toHaveBeenCalledWith({ where: { id: "document" }, data: { title: "Signed contract", category: "CONTRACTS" } });
    vi.mocked(tx.document.update).mockClear();
    form.set("category", "INVOICES");
    expect((await manageDocument("document", { ok: false }, form)).ok).toBe(false);
    expect(tx.document.update).not.toHaveBeenCalled();
  });
  it("soft deletion retains physical versions and audit history", async () => {
    const form = new FormData();
    form.set("intent", "delete");
    expect((await manageDocument("document", { ok: false }, form)).ok).toBe(
      true,
    );
    expect(tx.document.update).toHaveBeenCalledWith({
      where: { id: "document" },
      data: { deletedAt: expect.any(Date), deletedById: "admin" },
    });
    expect(files.finalize).not.toHaveBeenCalled();
    expect(tx.documentVersion.update).not.toHaveBeenCalled();
  });
});
