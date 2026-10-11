import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: mocks.snapshot } }));
import { getDocumentDashboard } from "../queries";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ role: "GM" });
  mocks.snapshot.mockResolvedValue([{ totalProjects: 5, mimeCounts: { "application/pdf": 2, "image/png": 1 }, recent: [] }]);
});
describe("document dashboard snapshot", () => {
  it("counts documents once, with all figures from a single database statement", async () => {
    const data = await getDocumentDashboard();
    expect(data.totalProjects).toBe(5);
    expect(data.totalDocuments).toBe(3);
    expect(data.fileTypes.reduce((sum, row) => sum + row.count, 0)).toBe(3);
    expect(data.fileTypes.find(row => row.key === "WORD")?.count).toBe(0);
    expect(mocks.snapshot).toHaveBeenCalledTimes(1);
    const sql = mocks.snapshot.mock.calls[0][0].join("");
    expect(sql).toContain('d."currentMimeType" IS NOT NULL');
    expect(sql).toContain('p."deletedAt" IS NULL');
    expect(sql).toContain('d."deletedAt" IS NULL');
    expect(sql).toContain('d."currentVersionNo">0');
  });
  it.each(["2026-10-11T08:30:00+00:00", "2026-10-11T08:30:00"])("preserves UTC for %s and selects bounded current successful uploads", async uploadedAt => {
    mocks.snapshot.mockResolvedValue([{ totalProjects: 1, mimeCounts: {}, recent: [{ id: "version", uploadedAt }] }]);
    const data = await getDocumentDashboard();
    const sql = mocks.snapshot.mock.calls[0][0].join("");
    expect(sql).toContain('v."documentId"=d.id');
    expect(sql).toContain('v."versionNo"=d."currentVersionNo"');
    expect(sql).toContain("v.state='READY'");
    expect(sql).toContain('ORDER BY v."uploadedAt" DESC,v.id DESC LIMIT 6');
    expect(data.recent[0].uploadedAt).toEqual(new Date("2026-10-11T08:30:00Z"));
  });
  it("does not access database after authentication rejection", async () => {
    mocks.auth.mockRejectedValue(new Error("Unauthorized"));
    await expect(getDocumentDashboard()).rejects.toThrow("Unauthorized");
    expect(mocks.snapshot).not.toHaveBeenCalled();
  });
  it("returns all configured file types with zeros for an empty repository", async () => {
    mocks.snapshot.mockResolvedValue([{ totalProjects: 0, mimeCounts: {}, recent: [] }]);
    const data = await getDocumentDashboard();
    expect(data.totalDocuments).toBe(0);
    expect(data.fileTypes).toHaveLength(4);
    expect(data.fileTypes.every(row => row.count === 0)).toBe(true);
    expect(data.recent).toEqual([]);
  });
  it("retains totals for a historical MIME type outside the current format groups", async () => {
    mocks.snapshot.mockResolvedValue([{ totalProjects: 1, mimeCounts: { "application/pdf": 2, "application/octet-stream": 1 }, recent: [] }]);
    const data = await getDocumentDashboard();
    expect(data.totalDocuments).toBe(3);
    expect(data.fileTypes.reduce((sum, row) => sum + row.count, 0)).toBe(2);
  });
});
