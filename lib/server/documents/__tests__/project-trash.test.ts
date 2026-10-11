import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), doc: vi.fn(), version: vi.fn(), report: vi.fn(), project: vi.fn(), records: vi.fn(), count: vi.fn(), attachment: vi.fn(), sign: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("../descriptions", () => ({ scheduleDescriptions: vi.fn() }));
vi.mock("@/lib/server/attachments/storage", () => ({ signObject: mocks.sign }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  document: { findFirst: mocks.doc }, documentVersion: { findFirst: mocks.version },
  progressReport: { findUnique: mocks.report, findFirst: mocks.report, findMany: mocks.records, count: mocks.count },
  project: { findUnique: mocks.project }, attachment: { findFirst: mocks.attachment },
} }));
import { getDocument, getDocumentDelivery } from "../queries";
import { getHistoricalRecord, listHistoricalRecords } from "@/lib/server/history/queries";
import { getAttachmentDownloadUrl, getReportAttachments } from "@/lib/server/attachments/queries";
beforeEach(() => {
  vi.clearAllMocks(); mocks.user.mockResolvedValue({ role: "ADMIN" });
  for (const fn of [mocks.doc, mocks.version, mocks.report, mocks.project, mocks.attachment]) fn.mockResolvedValue(null);
});
it.each(["ADMIN", "GM"])("blocks %s document details and version delivery for a deleted parent, including pinned official evidence", async role => {
  mocks.user.mockResolvedValue({ role });
  expect(await getDocument("d")).toBeNull(); expect(await getDocumentDelivery("d", "v")).toBeNull();
  expect(mocks.doc.mock.calls[0][0].where.project).toEqual({ deletedAt: null });
  const where = mocks.version.mock.calls[0][0].where;
  expect(where.document).toEqual({ project: { deletedAt: null } });
  expect(where.OR).toHaveLength(2); // The parent guard is ANDed with both ordinary and pinned visibility.
  expect(mocks.sign).not.toHaveBeenCalled();
});
it("guards legacy report details, lists and signed attachment delivery", async () => {
  expect(await getHistoricalRecord("r")).toBeNull();
  expect((await listHistoricalRecords("p")).records).toEqual([]);
  expect(mocks.report.mock.calls[0][0].where.project).toEqual({ deletedAt: null });
  expect(mocks.project.mock.calls[0][0].where).toEqual({ id: "p", deletedAt: null });
  expect(mocks.records).not.toHaveBeenCalled(); expect(mocks.count).not.toHaveBeenCalled();
  expect(await getAttachmentDownloadUrl("a")).toBeNull();
  expect((await getReportAttachments("r")).attachments).toEqual([]);
  expect(mocks.attachment.mock.calls[0][0].where.AND).toContainEqual({ report: { project: { deletedAt: null } } });
  expect(mocks.report.mock.calls[1][0].where.AND).toContainEqual({ project: { deletedAt: null } });
  expect(mocks.sign).not.toHaveBeenCalled();
});
