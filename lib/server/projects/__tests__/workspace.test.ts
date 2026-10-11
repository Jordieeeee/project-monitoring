import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  user: vi.fn(), project: vi.fn(), reports: vi.fn(), reportCount: vi.fn(), projects: vi.fn(), projectCount: vi.fn(), projectGroups: vi.fn(),
  documents: vi.fn(), attachments: vi.fn(), activities: vi.fn(), activityCount: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findFirst: mocks.project, findMany: mocks.projects, count: mocks.projectCount, groupBy: mocks.projectGroups },
    progressReport: { findMany: mocks.reports, count: mocks.reportCount },
    document: { findMany: mocks.documents }, attachment: { findMany: mocks.attachments },
    activityLog: { findMany: mocks.activities, count: mocks.activityCount },
  }
}));
import { getProjectActivity, projectActivityWhere } from "../workspace";
beforeEach(() => {
  vi.clearAllMocks(); mocks.project.mockResolvedValue({ id: "project-a" }); mocks.user.mockResolvedValue({ role: "GM", orgId: "twd" });
  for(const fn of [mocks.reports, mocks.projects, mocks.documents, mocks.attachments, mocks.activities, mocks.projectGroups]) fn.mockResolvedValue([]);
  for(const fn of [mocks.reportCount, mocks.projectCount, mocks.activityCount]) fn.mockResolvedValue(0);
});
describe("workspace authorized queries", () => {
  it("makes no data reads after authentication rejection", async () => {
    mocks.user.mockRejectedValue(new Error("Unauthorized"));
    for(const read of [() => getProjectActivity("project-a")]) await expect(read()).rejects.toThrow("Unauthorized");
    expect(mocks.projectCount).not.toHaveBeenCalled(); expect(mocks.projectGroups).not.toHaveBeenCalled(); expect(mocks.reports).not.toHaveBeenCalled(); expect(mocks.activities).not.toHaveBeenCalled();
  });
  it("includes historical report and attachment events without widening to other IDs", async () => {
    mocks.reports.mockResolvedValue([{ id: "report-a" }]); mocks.documents.mockResolvedValue([{ id: "document-a" }]); mocks.attachments.mockResolvedValue([{ id: "file-a" }]);
    await getProjectActivity("project-a", "2");
    const where = projectActivityWhere("project-a", ["report-a"], ["document-a"], ["file-a"]);
    expect(mocks.activities).toHaveBeenCalledWith(expect.objectContaining({ where, take: 30, skip: 30 }));
    expect(where.OR).toContainEqual({ entityType: "ProgressReport", entityId: { in: ["report-a"] } });
    expect(where.OR).toContainEqual({ entityType: "Attachment", entityId: { in: ["file-a"] } });
  });
});

it("does not return activities or child records for a deleted project", async () => {
  mocks.project.mockResolvedValue(null);
  expect(await getProjectActivity("deleted", "2")).toEqual({ entries: [], count: 0, page: 2 });
  expect(mocks.reports).not.toHaveBeenCalled(); expect(mocks.activities).not.toHaveBeenCalled();
  expect(mocks.project).toHaveBeenCalledWith({ where: { id: "deleted", deletedAt: null }, select: { id: true } });
});
