import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), documents: vi.fn(), documentCount: vi.fn(), versions: vi.fn(), projects: vi.fn(), attachments: vi.fn(), attachmentCount: vi.fn() }));
vi.mock("../descriptions", () => ({ scheduleDescriptions: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/server/attachments/storage", () => ({ signObject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { document: { findMany: mocks.documents, count: mocks.documentCount }, documentVersion: { findMany: mocks.versions }, project: { findMany: mocks.projects }, attachment: { findMany: mocks.attachments, count: mocks.attachmentCount } } }));
import { getHistoricalProjectFiles, listDocuments } from "../queries";
beforeEach(() => {
  vi.clearAllMocks(); mocks.user.mockResolvedValue({ role: "GM" });
  for(const fn of [mocks.documents, mocks.versions, mocks.projects, mocks.attachments]) fn.mockResolvedValue([]);
  mocks.documentCount.mockResolvedValue(0); mocks.attachmentCount.mockResolvedValue(0);
});
describe("document discovery and retained evidence", () => {
  it("reuses an already selected current version without a second version query", async () => {
    const latest = { id: "current", versionNo: 1, state: "READY", uploadedBy: { name: "Admin" } };
    mocks.documents.mockResolvedValue([{ id: "doc-a", currentVersionNo: 1, versions: [latest] }]);
    const result = await listDocuments({});
    expect(result.documents[0].currentVersion).toEqual({ ...latest, documentId: "doc-a" });
    expect(mocks.versions).not.toHaveBeenCalled();
  });
  it("does not query versions when no current version has been published", async () => {
    mocks.documents.mockResolvedValue([{ id: "doc-a", currentVersionNo: 0, versions: [{ versionNo: 1, state: "QUARANTINED" }] }]);
    expect((await listDocuments({})).documents[0].currentVersion).toBeNull();
    expect(mocks.versions).not.toHaveBeenCalled();
  });
  it("fetches only unresolved current versions in a mixed document page", async () => {
    mocks.documents.mockResolvedValue([
      { id: "ready", currentVersionNo: 1, versions: [{ id: "ready-v1", versionNo: 1 }] },
      { id: "failed", currentVersionNo: 2, versions: [{ id: "failed-v3", versionNo: 3, state: "FAILED" }] },
    ]);
    mocks.versions.mockResolvedValue([{ id: "retained-v2", documentId: "failed", versionNo: 2 }]);
    const result = await listDocuments({});
    expect(result.documents.map(doc => doc.currentVersion?.id)).toEqual(["ready-v1", "retained-v2"]);
    expect(mocks.versions).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ documentId: "failed", versionNo: 2 }] } }));
  });
  it("retains the current ready version when the latest replacement failed", async () => {
    mocks.documents.mockResolvedValue([{ id: "doc-a", currentVersionNo: 1, versions: [{ id: "failed-version", versionNo: 2, state: "QUARANTINED" }] }]);
    mocks.versions.mockResolvedValue([{ id: "ready-version", documentId: "doc-a", versionNo: 1, state: "READY" }]);
    const result = await listDocuments({});
    expect(result.documents[0].currentVersion?.id).toBe("ready-version");
    expect(result.documents[0].versions[0].id).toBe("failed-version");
    expect(mocks.versions).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ documentId: "doc-a", versionNo: 1 }] } }));
  });
  it("does not expose the document trash list to GM", async () => {
    await listDocuments({ trash: true });
    expect(mocks.documents).toHaveBeenCalledWith(expect.objectContaining({ where: { project: { deletedAt: null }, deletedAt: null } }));
  });
  it("keeps historical originals discoverable unless a visible ready import replaces the link", async () => {
    mocks.versions.mockResolvedValue([{ sourceAttachmentId: "imported-a" }]);
    await getHistoricalProjectFiles("project-a", "2", "report");
    expect(mocks.versions).toHaveBeenCalledWith(expect.objectContaining({ where: { state: "READY", sourceAttachmentId: { not: null }, document: { projectId: "project-a", deletedAt: null } } }));
    expect(mocks.attachments).toHaveBeenCalledWith(expect.objectContaining({ take: 30, skip: 30, where: { report: { projectId: "project-a", project: { deletedAt: null } }, id: { notIn: ["imported-a"] }, filename: { contains: "report", mode: "insensitive" } } }));
  });
  it("rejects document discovery before any query when authentication fails", async () => {
    mocks.user.mockRejectedValue(new Error("Unauthorized"));
    await expect(getHistoricalProjectFiles("project-a")).rejects.toThrow("Unauthorized");
    await expect(listDocuments({})).rejects.toThrow("Unauthorized");
    expect(mocks.versions).not.toHaveBeenCalled(); expect(mocks.documents).not.toHaveBeenCalled();
  });
});

describe("validated current-version file type filtering", () => {
  it.each(["PDF", "pdf", "WORD", "word", "EXCEL", "images"])("filters %s metadata together with search", async value => {
    await listDocuments({ fileType: value, q: "Plan", projectId: "project-a" });
    const where = mocks.documents.mock.calls[0][0].where;
    expect(where.currentMimeType.in).toBeDefined();
    expect(where.projectId).toBe("project-a");
    expect(where.OR).toHaveLength(3);
    expect(where.deletedAt).toBeNull();
    expect(where).not.toHaveProperty("category");
    expect(mocks.documentCount).toHaveBeenCalledWith({ where });
  });
  it("invalid types never broaden authorized trash visibility", async () => {
    await listDocuments({ fileType: "exe", trash: true });
    expect(mocks.documents.mock.calls[0][0].where).toEqual({ project: { deletedAt: null }, deletedAt: null });
  });
  it("All Files and reset remove the file filter while retaining visibility", async () => {
    await listDocuments({ fileType: "" });
    expect(mocks.documents.mock.calls[0][0].where).toEqual({ project: { deletedAt: null }, deletedAt: null });
  });
});
