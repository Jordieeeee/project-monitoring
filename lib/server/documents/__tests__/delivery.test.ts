import { beforeEach, describe, expect, it, vi } from "vitest";
const { auth, delivery, bytes, audit, markMissing } = vi.hoisted(() => ({
  auth: vi.fn(),
  delivery: vi.fn(),
  bytes: vi.fn(),
  audit: vi.fn(),
  markMissing: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: auth }));
vi.mock("@/lib/server/documents/queries", () => ({
  getDocumentDelivery: delivery,
}));
vi.mock("@/lib/server/documents/storage", () => ({ openStoredFile: bytes }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    activityLog: { create: audit },
    documentVersion: { updateMany: markMissing },
  },
}));
import { GET } from "@/app/documents/[id]/versions/[versionId]/route";
import {
  DocumentStorageError,
  StorageIntegrityError,
} from "@/lib/server/documents/storage-errors";
const version = {
  id: "version",
  filename: "Plan.pdf",
  storageKey: "Projects/private/version.pdf",
  fileSize: 5,
  sha256: "a".repeat(64),
  mimeType: "application/pdf",
  document: { projectId: "project" },
};
const context = {
  params: Promise.resolve({ id: "document", versionId: "version" }),
};
beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ id: "gm", role: "GM", orgId: "twd" });
  delivery.mockResolvedValue({ kind: "local", version });
  bytes.mockResolvedValue(Buffer.from("12345"));
  audit.mockResolvedValue({});
  markMissing.mockResolvedValue({ count: 1 });
});
describe("protected document delivery", () => {
  it("requires authentication before looking up files", async () => {
    auth.mockRejectedValue(new Error("LOGIN_REDIRECT"));
    await expect(
      GET(
        new Request("https://twd.test/documents/document/versions/version"),
        context,
      ),
    ).rejects.toThrow("LOGIN_REDIRECT");
    expect(delivery).not.toHaveBeenCalled();
  });
  it("does not disclose unavailable versions", async () => {
    delivery.mockResolvedValue(null);
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(response.status).toBe(404);
    expect(bytes).not.toHaveBeenCalled();
  });
  it("permits GM preview with private response headers and no filesystem reference", async () => {
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("inline");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-security-policy")).toContain(
      "sandbox",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe("12345");
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "DOCUMENT_PREVIEWED" }),
      }),
    );
  });
  it("honors explicit downloads", async () => {
    const response = await GET(
      new Request(
        "https://twd.test/documents/document/versions/version?download=1",
      ),
      context,
    );
    expect(response.headers.get("content-disposition")).toContain("attachment");
  });
  it("audits the in-app viewer's ?preview=1 read of an Office file as a view, still sent as an attachment", async () => {
    delivery.mockResolvedValue({
      kind: "local",
      version: {
        ...version,
        filename: "Plan.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
    });
    const response = await GET(
      new Request(
        "https://twd.test/documents/document/versions/version?preview=1",
      ),
      context,
    );
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "DOCUMENT_PREVIEWED" }),
      }),
    );
  });
  it("audits an Office file fetched without ?preview=1 as a download", async () => {
    delivery.mockResolvedValue({
      kind: "local",
      version: { ...version, filename: "Plan.zip", mimeType: "application/zip" },
    });
    await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "DOCUMENT_DOWNLOADED" }),
      }),
    );
  });
  it("supports valid PDF byte ranges", async () => {
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version", {
        headers: { range: "bytes=1-3" },
      }),
      context,
    );
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 1-3/5");
    expect(await response.text()).toBe("234");
  });
  it.each(["bytes=10-20", "bytes=3-1", "bytes=1-2,3-4", "bytes=-0", "garbage"])(
    "rejects malformed range %s",
    async (range) => {
      const response = await GET(
        new Request("https://twd.test/documents/document/versions/version", {
          headers: { range },
        }),
        context,
      );
      expect(response.status).toBe(416);
    },
  );
  it("marks failed integrity unavailable and returns a controlled response", async () => {
    bytes.mockRejectedValue(new StorageIntegrityError("checksum mismatch /private/host/path"));
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("/private");
    expect(markMissing).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ state: "MISSING" }),
      }),
    );
  });
  it.each([
    ["an unmounted storage volume", new DocumentStorageError("volume /Volumes/TWD unavailable")],
    ["a permissions change", Object.assign(new Error("EACCES /private/host/path"), { code: "EACCES" })],
    ["the open-file limit", Object.assign(new Error("EMFILE"), { code: "EMFILE" })],
    ["a read I/O error", Object.assign(new Error("EIO"), { code: "EIO" })],
  ])("leaves the version untouched and retryable on %s", async (_label, failure) => {
    bytes.mockRejectedValue(failure);
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("30");
    const text = await response.text();
    expect(text).toContain("temporarily unavailable");
    expect(text).not.toContain("/private");
    expect(text).not.toContain("/Volumes");
    expect(markMissing).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
  it("does not misclassify an audit outage as missing content", async () => {
    audit.mockRejectedValue(new Error("Database audit temporarily offline"));
    const response = await GET(
      new Request("https://twd.test/documents/document/versions/version"),
      context,
    );
    expect(response.status).toBe(200);
    expect(markMissing).not.toHaveBeenCalled();
  });
});
