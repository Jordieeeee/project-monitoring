import "server-only";
import { constants } from "node:fs";
import {
  mkdir,
  realpath,
  lstat,
  open,
  statfs,
  link,
  unlink,
  access,
} from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileTypeFromBuffer } from "file-type";
import {
  allowedTypeFor,
  MAX_ATTACHMENT_BYTES,
  sanitiseFilename,
} from "@/lib/attachments";

const runFile = promisify(execFile);
import { configuredStorageRoot, scannerConfiguration } from "./runtime.mjs";
import { DocumentStorageError, StorageIntegrityError } from "./storage-errors";
export { DocumentStorageError, StorageIntegrityError };
const DAMAGED = "This file is missing or damaged. Contact the administrator.";
const VOLUME_UNAVAILABLE =
  "The backend document storage is unavailable. Ask the administrator to check that the storage volume is connected.";
export function validStorageKey(key: string): boolean {
  return (
    key.length < 600 &&
    !key.includes("\\") &&
    !key.includes(":") &&
    !path.isAbsolute(key) &&
    key
      .split("/")
      .every((segment) => /^[A-Za-z0-9_-]+(?:\.[a-z0-9]+)?$/.test(segment))
  );
}
export async function storageRoot(): Promise<string> {
  let configured: string;
  try { configured = configuredStorageRoot(); }
  catch (error) { throw new DocumentStorageError((error as Error).message); }
  const root = await realpath(configured).catch(() => {
    throw new DocumentStorageError(
      "The backend storage directory is unavailable. Ask the administrator to mount the storage volume or run npm run storage:check -- --init, then retry.",
    );
  });
  const codeRoot = await realpath(process.cwd());
  const info = await lstat(configured);
  if (!info.isDirectory() || info.isSymbolicLink())
    throw new DocumentStorageError("Document storage must be a real directory, not a symbolic link.");
  if (root === codeRoot || root.startsWith(codeRoot + path.sep))
    throw new DocumentStorageError(
      "Document storage must be outside the application directory.",
    );
  if (process.platform !== "win32" && (info.mode & 0o077))
    throw new DocumentStorageError("Restrict backend document storage to the service account (chmod 700), then run npm run storage:check.");
  return root;
}
/** Lightweight UI probe; each upload still performs a real scan before publication. */
export async function uploadReadiness(): Promise<{ ready: boolean; message?: string }> {
  try {
    const root = await storageRoot();
    await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
    const scanner = scannerConfiguration();
    await access(scanner.executable, constants.X_OK);
    if (process.env.DOCUMENT_SCANNER_DATABASE)
      await access(process.env.DOCUMENT_SCANNER_DATABASE, constants.R_OK);
    return { ready: true };
  } catch (error) {
    return { ready: false, message: error instanceof DocumentStorageError ? error.message : "The backend storage or scanner needs setup. Ask the administrator to run npm run storage:check on the backend PC, then reload this page." };
  }
}
/** No caller supplies a filesystem path. Every segment and parent is checked. */
export async function resolveStorageKey(
  key: string,
  createParents = false,
): Promise<string> {
  if (!validStorageKey(key))
    throw new StorageIntegrityError("Invalid storage reference.");
  const root = await storageRoot();
  const segments = key.split("/");
  let parent = root;
  for (const segment of segments.slice(0, -1)) {
    parent = path.join(parent, segment);
    if (createParents)
      await mkdir(parent, { mode: 0o700 }).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        },
      );
    const info = await lstat(parent);
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (await realpath(parent)) !== parent
    )
      throw new StorageIntegrityError("Unsafe storage directory.");
  }
  return path.join(parent, segments.at(-1)!);
}
export async function inspectUpload(
  bytes: Uint8Array,
  filename: string,
  claimedMime: string,
) {
  if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES)
    throw new DocumentStorageError(
      "Choose a non-empty file of at most 20 MiB.",
    );
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined);
  const allowed = detected && allowedTypeFor(detected.mime);
  // Generic CFB containers cannot distinguish legacy DOC/XLS safely. Require PDF or modern Office.
  if (!allowed)
    throw new DocumentStorageError(
      "The file content is unsupported. Use PDF, Word (DOCX), Excel (XLSX), PowerPoint (PPTX), JPEG, PNG, WebP or ZIP; convert legacy Office files first.",
    );
  if (
    claimedMime &&
    claimedMime !== "application/octet-stream" &&
    allowedTypeFor(claimedMime)?.mime !== allowed.mime
  )
    throw new DocumentStorageError(
      "The file content does not match its declared type.",
    );
  const extension = path.extname(filename).toLowerCase();
  if (
    ![
      allowed.extension,
      ...(allowed.extension === ".jpg" ? [".jpeg"] : []),
    ].includes(extension)
  )
    throw new DocumentStorageError(
      "The filename extension does not match the inspected content.",
    );
  return {
    filename: sanitiseFilename(filename, allowed.extension),
    mimeType: allowed.mime,
    extension: allowed.extension,
    fileSize: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
export async function stageFile(
  id: string,
  bytes: Uint8Array,
): Promise<string> {
  const root = await storageRoot();
  const disk = await statfs(root);
  const reserve = Number(process.env.DOCUMENT_MIN_FREE_MIB ?? 512);
  if (!Number.isFinite(reserve) || reserve < 64)
    throw new DocumentStorageError(
      "Storage capacity configuration is invalid.",
    );
  if (disk.bavail * disk.bsize < reserve * 1024 * 1024 + bytes.length)
    throw new DocumentStorageError(
      "Document storage is nearly full. Contact the administrator.",
    );
  const key = `Staging/${id}.part`;
  const target = await resolveStorageKey(key, true);
  const handle = await open(
    target,
    constants.O_CREAT |
      constants.O_EXCL |
      constants.O_WRONLY |
      (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
  } catch (error) {
    await unlink(target).catch(() => {});
    throw error;
  }
  return key;
}
export async function scanStagedFile(key: string): Promise<void> {
  let scanner;
  try { scanner = scannerConfiguration(); }
  catch { throw new DocumentStorageError("Malware scanning is unavailable. The upload remains quarantined until it can be checked. Ask the administrator to run npm run storage:check on the backend PC."); }
  const file = await resolveStorageKey(key);
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink()) throw new DocumentStorageError("Unsafe staged file.");
  try {
    await runFile(scanner.executable, [...scanner.args, "--", file], {
      timeout: 60_000,
      maxBuffer: 64 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 1)
      throw new DocumentStorageError("The safety check rejected this file. Malware, encryption or inspection limits prevented publication. Choose a safe, unencrypted document; the previous version is retained.");
    throw new DocumentStorageError(
      "The scanner is unavailable or its signatures need updating. This upload has not been published. Ask the administrator to update ClamAV and run npm run storage:check on the backend PC.",
    );
  }
}
export async function finalizeFile(
  stagingKey: string,
  finalKey: string,
): Promise<void> {
  const source = await resolveStorageKey(stagingKey);
  const target = await resolveStorageKey(finalKey, true);
  // Same-volume link is atomic and refuses overwrite. Immutable destination first, staging cleanup second.
  await link(source, target);
  await unlink(source);
}
export async function openStoredFile(
  key: string,
  expectedSize: number,
  expectedHash: string | null,
) {
  if (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_ATTACHMENT_BYTES)
    throw new StorageIntegrityError("Invalid stored file size.");
  // A failure here is about the volume, never about this file.
  const root = await storageRoot();
  let handle;
  try {
    handle = await open(
      await resolveStorageKey(key),
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
  } catch (error) {
    throw await classifyOpenFailure(root, key, error);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size !== expectedSize || !expectedHash)
      throw new StorageIntegrityError(DAMAGED);
    // Files are bounded at 20 MiB. Verify on the same open handle used for delivery.
    const bytes = await handle.readFile();
    if (createHash("sha256").update(bytes).digest("hex") !== expectedHash)
      throw new StorageIntegrityError("File integrity verification failed.");
    return bytes;
  } finally {
    await handle.close();
  }
}

/**
 * Call a file missing only when the volume that should hold it is demonstrably
 * present. An unmounted drive often leaves its empty mount-point directory
 * behind, which still passes `storageRoot()`; the key's top-level folder
 * (`Projects`, `Staging`) does not survive that, so its absence means the
 * volume is gone rather than this one file. Permission, open-file-limit and
 * I/O errors are returned unchanged: they are not evidence about the file.
 */
async function classifyOpenFailure(
  root: string,
  key: string,
  error: unknown,
): Promise<unknown> {
  if (error instanceof StorageIntegrityError) return error;
  const code = (error as NodeJS.ErrnoException)?.code;
  // O_NOFOLLOW refused a symbolic link where an immutable file belongs.
  if (code === "ELOOP") return new StorageIntegrityError(DAMAGED);
  if (code !== "ENOENT" && code !== "ENOTDIR") return error;
  const top = await lstat(path.join(root, key.split("/")[0]))
    .then((info) => info.isDirectory() && !info.isSymbolicLink())
    .catch(() => false);
  return top
    ? new StorageIntegrityError(DAMAGED)
    : new DocumentStorageError(VOLUME_UNAVAILABLE);
}

/** Only discard this request’s unpublished temporary bytes, never a stored version. */
export async function discardStagedFile(key: string): Promise<void> {
  if (!/^Staging\/[0-9a-f-]{36}\.part$/i.test(key)) throw new DocumentStorageError("Invalid temporary upload reference.");
  const target = await resolveStorageKey(key);
  await unlink(target).catch(error => { if (error.code !== "ENOENT") throw error; });
}
