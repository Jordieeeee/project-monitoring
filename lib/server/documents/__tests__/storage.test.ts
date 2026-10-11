import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  inspectUpload,
  validStorageKey,
  resolveStorageKey,
  storageRoot,
  stageFile,
  finalizeFile,
  openStoredFile,
  scanStagedFile,
} from "../storage";
const pdf = Buffer.from(
  "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF",
);
let root: string;
const original = {
  root: process.env.DOCUMENT_STORAGE_ROOT,
  scanner: process.env.DOCUMENT_SCANNER_EXECUTABLE,
  reserve: process.env.DOCUMENT_MIN_FREE_MIB,
};
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "twd-storage-test-"));
  process.env.DOCUMENT_STORAGE_ROOT = root;
  delete process.env.DOCUMENT_SCANNER_EXECUTABLE;
  process.env.DOCUMENT_MIN_FREE_MIB = "64";
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  for (const [key, value] of Object.entries({
    DOCUMENT_STORAGE_ROOT: original.root,
    DOCUMENT_SCANNER_EXECUTABLE: original.scanner,
    DOCUMENT_MIN_FREE_MIB: original.reserve,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});
describe("local repository boundaries", () => {
  it.each([
    "../secret",
    "/tmp/secret",
    "Projects/../secret",
    "Projects//file",
    "C:/secret",
    "Projects\\secret",
    "Projects/file.html",
    "",
  ])("rejects unsafe reference %s", (key) => {
    // HTML has a syntactically valid storage key, but is rejected by content inspection.
    expect(validStorageKey(key)).toBe(key === "Projects/file.html");
  });
  it("accepts only configured absolute storage outside the code tree", async () => {
    process.env.DOCUMENT_STORAGE_ROOT = ".";
    await expect(storageRoot()).rejects.toThrow(/Configure/);
    process.env.DOCUMENT_STORAGE_ROOT = process.cwd();
    await expect(storageRoot()).rejects.toThrow(/outside/);
  });
  it("rejects symlink parents", async () => {
    await symlink(tmpdir(), path.join(root, "Projects"), "dir");
    await expect(resolveStorageKey("Projects/file.pdf")).rejects.toThrow(
      /Unsafe/,
    );
  });
  it("rejects final symlink files", async () => {
    await writeFile(path.join(root, "source.pdf"), pdf);
    await symlink(path.join(root, "source.pdf"), path.join(root, "alias.pdf"));
    await expect(
      openStoredFile(
        "alias.pdf",
        pdf.length,
        createHash("sha256").update(pdf).digest("hex"),
      ),
    ).rejects.toThrow();
  });
  it("inspects content and computes a stable checksum", async () => {
    const inspected = await inspectUpload(pdf, "report.pdf", "application/pdf");
    expect(inspected.mimeType).toBe("application/pdf");
    expect(inspected.sha256).toBe(
      createHash("sha256").update(pdf).digest("hex"),
    );
  });
  it("rejects a disguised executable", async () => {
    await expect(
      inspectUpload(
        Buffer.from("MZ<script>alert(1)</script>"),
        "report.pdf",
        "application/pdf",
      ),
    ).rejects.toThrow(/unsupported/);
  });
  it("rejects incorrect extension and declared type", async () => {
    await expect(
      inspectUpload(pdf, "report.exe", "application/pdf"),
    ).rejects.toThrow(/extension/);
    await expect(inspectUpload(pdf, "report.pdf", "image/png")).rejects.toThrow(
      /declared/,
    );
  });
  it("rejects empty and oversized files", async () => {
    await expect(
      inspectUpload(Buffer.alloc(0), "report.pdf", "application/pdf"),
    ).rejects.toThrow(/non-empty/);
    await expect(
      inspectUpload(
        Buffer.alloc(20 * 1024 * 1024 + 1),
        "report.pdf",
        "application/pdf",
      ),
    ).rejects.toThrow(/20 MiB/);
  });
  it("never publishes without a scanner", async () => {
    const key = await stageFile("test", pdf);
    await expect(scanStagedFile(key)).rejects.toThrow(/quarantined/);
  });
  it("finalizes atomically, refuses overwrite, and verifies delivery", async () => {
    const inspected = await inspectUpload(pdf, "report.pdf", "application/pdf");
    const key = "Projects/project/Reports/document/version.pdf";
    await finalizeFile(await stageFile("first", pdf), key);
    expect(await openStoredFile(key, pdf.length, inspected.sha256)).toEqual(
      pdf,
    );
    await expect(
      resolveStorageKey("Staging/first.part").then((file) =>
        import("node:fs/promises").then(({ stat }) => stat(file)),
      ),
    ).rejects.toThrow();
    await expect(
      finalizeFile(await stageFile("second", pdf), key),
    ).rejects.toThrow();
    expect(await openStoredFile(key, pdf.length, inspected.sha256)).toEqual(
      pdf,
    );
  });
  it("detects missing bytes and checksum corruption", async () => {
    await mkdir(path.join(root, "Projects"));
    await writeFile(path.join(root, "Projects", "file.pdf"), pdf);
    await expect(
      openStoredFile("Projects/file.pdf", pdf.length + 1, "0".repeat(64)),
    ).rejects.toThrow(/missing or damaged/);
    await expect(
      openStoredFile("Projects/file.pdf", pdf.length, "0".repeat(64)),
    ).rejects.toThrow(/integrity/);
  });
  it("enforces a free-space reserve", async () => {
    process.env.DOCUMENT_MIN_FREE_MIB = "1000000000000";
    await expect(stageFile("full", pdf)).rejects.toThrow(/nearly full/);
  });
});
