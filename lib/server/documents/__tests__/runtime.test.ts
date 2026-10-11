import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { configuredStorageRoot, scannerConfiguration } from "../runtime.mjs";
import { canUploadDocuments } from "@/lib/documents";
beforeEach(() => {
  for (const key of ["DOCUMENT_STORAGE_ROOT", "LOCAL_UPLOAD_DIR", "DOCUMENT_SCANNER_EXECUTABLE", "DOCUMENT_SCANNER_DATABASE"]) vi.stubEnv(key, "");
});
afterEach(() => vi.unstubAllEnvs());
describe("backend storage configuration and upload permissions", () => {
  it("supports the requested LOCAL_UPLOAD_DIR alias", () => {
    vi.stubEnv("LOCAL_UPLOAD_DIR", path.resolve("../private-files"));
    expect(configuredStorageRoot()).toBe(path.resolve("../private-files"));
  });
  it("rejects contradictory roots instead of splitting writes and reads", () => {
    vi.stubEnv("LOCAL_UPLOAD_DIR", path.resolve("../one"));
    vi.stubEnv("DOCUMENT_STORAGE_ROOT", path.resolve("../two"));
    expect(configuredStorageRoot).toThrow(/same directory/);
  });
  it("rejects unconfigured or relative roots", () => {
    expect(configuredStorageRoot).toThrow(/Configure/);
    vi.stubEnv("LOCAL_UPLOAD_DIR", "relative-folder");
    expect(configuredStorageRoot).toThrow(/absolute/);
  });
  it("never silently substitutes a scanner", () => {
    expect(scannerConfiguration).toThrow(/SCANNER_EXECUTABLE/);
    vi.stubEnv("DOCUMENT_SCANNER_EXECUTABLE", "clamscan");
    expect(scannerConfiguration).toThrow(/absolute/);
  });
  it("requires fresh signatures and rejects uninspectable encrypted/oversized content", () => {
    vi.stubEnv("DOCUMENT_SCANNER_EXECUTABLE", path.resolve("../scanner"));
    vi.stubEnv("DOCUMENT_SCANNER_DATABASE", path.resolve("../signatures"));
    expect(scannerConfiguration().args).toEqual(expect.arrayContaining(["--fail-if-cvd-older-than=3", "--alert-encrypted=yes", "--alert-exceeds-max=yes", `--database=${path.resolve("../signatures")}`]));
    vi.stubEnv("DOCUMENT_SCANNER_DATABASE", "relative");
    expect(scannerConfiguration).toThrow(/absolute/);
  });
  it.each(["ADMIN", "GM"])("allows %s uploads only on editable projects", role => {
    expect(canUploadDocuments(role, "ONGOING")).toBe(true);
    expect(canUploadDocuments(role, "COMPLETED")).toBe(true);
    expect(canUploadDocuments(role, "ARCHIVED")).toBe(false);
  });
  it.each(["SLW_SUBMITTER", "TWD_VIEWER", "unknown"])("denies %s upload UI permissions", role => {
    expect(canUploadDocuments(role, "ONGOING")).toBe(false);
  });
});
