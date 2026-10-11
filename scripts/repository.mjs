#!/usr/bin/env node
/** Operator-only tooling. No command mutates without --apply; never deletes source objects. */
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createClient } from "@supabase/supabase-js";
import {
  mkdir,
  realpath,
  lstat,
  open,
  link,
  unlink,
  readFile,
  writeFile,
  readdir,
} from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { configuredStorageRoot, scannerConfiguration } from "../lib/server/documents/runtime.mjs";
const run = promisify(execFile);
const args = process.argv.slice(2);
const command = args[0];
if (!command || args.includes("--help")) {
  console.log(
    "repository.mjs inventory|import|copy|reconcile|backup [--apply --writes-stopped --actor <active Admin UUID>]. Backup also requires DOCUMENT_BACKUP_ROOT on a separate protected destination. Configure environment; default is read-only. Import creates historical mappings; copy verifies and scans local copies. Reconcile verifies files; --recover <version UUID> retries one quarantined upload; --fail <version UUID> --reason <text> abandons an unrecoverable pending version while retaining its bytes and history. No source objects or old versions are deleted.",
  );
  process.exit(0);
}
config({ path: ".env.local", quiet: true });
const apply = args.includes("--apply");
if (apply && !args.includes("--writes-stopped"))
  throw new Error(
    "Stop application writes and supply --writes-stopped before applying repository operations.",
  );
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
let actor;
async function actorForWrite() {
  if (actor) return actor;
  const id = args[args.indexOf("--actor") + 1];
  if (!args.includes("--actor"))
    throw new Error(
      "Applying operations requires --actor <active TWD Admin UUID>.",
    );
  actor = await prisma.user.findFirst({
    where: { id, status: "ACTIVE", role: "ADMIN", org: { type: "TWD" } },
  });
  if (!actor) throw new Error("Actor must be an active TWD administrator.");
  return actor;
}
async function root() {
  const configured = configuredStorageRoot();
  const resolved = await realpath(configured);
  const code = await realpath(process.cwd());
  if (resolved === code || resolved.startsWith(code + path.sep))
    throw new Error("Storage must be outside the application directory.");
  return resolved;
}
async function filePath(key, create = false) {
  if (
    !key ||
    key.length > 600 ||
    key.includes("\\") ||
    key.includes(":") ||
    !key.split("/").every((s) => /^[A-Za-z0-9_-]+(?:\.[a-z0-9]+)?$/.test(s))
  )
    throw new Error("Invalid storage key.");
  let parent = await root();
  const parts = key.split("/");
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    if (create)
      await mkdir(parent, { mode: 0o700 }).catch((e) => {
        if (e.code !== "EEXIST") throw e;
      });
    const stat = await lstat(parent);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (await realpath(parent)) !== parent
    )
      throw new Error("Unsafe storage directory.");
  }
  return path.join(parent, parts.at(-1));
}
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function readVerified(key, size, sha256) {
  const handle = await open(
    await filePath(key),
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== size || size > 20 * 1024 * 1024)
      throw new Error("File size mismatch.");
    const bytes = await handle.readFile();
    if (hash(bytes) !== sha256) throw new Error("Checksum mismatch.");
    return bytes;
  } finally {
    await handle.close();
  }
}
async function scan(key) {
  const scanner = scannerConfiguration();
  await run(
    scanner.executable,
    [...scanner.args, "--", await filePath(key)],
    { timeout: 60000, maxBuffer: 65536, windowsHide: true },
  );
}
async function audit(tx, id, action, details) {
  const who = await actorForWrite();
  await tx.activityLog.create({
    data: {
      userId: who.id,
      orgId: who.orgId,
      entityType: "Document",
      entityId: id,
      action,
      details,
    },
  });
}
async function inventory() {
  const [users, projects, reports, attachments, documents, versions] =
    await Promise.all([
      prisma.user.groupBy({ by: ["role", "status"], _count: true }),
      prisma.project.count(),
      prisma.progressReport.groupBy({ by: ["status"], _count: true }),
      prisma.attachment.aggregate({ _count: true, _sum: { fileSize: true } }),
      prisma.document.count(),
      prisma.documentVersion.groupBy({
        by: ["backend", "state"],
        _count: true,
      }),
    ]);
  console.log(
    JSON.stringify(
      { users, projects, reports, attachments, documents, versions },
      null,
      2,
    ),
  );
}
async function importLegacy() {
  const attachments = await prisma.attachment.findMany({
    include: { report: { select: { projectId: true } } },
    orderBy: { id: "asc" },
  });
  for (const attachment of attachments) {
    if (
      await prisma.documentVersion.findUnique({
        where: { sourceAttachmentId: attachment.id },
      })
    )
      continue;
    if (!apply) {
      console.log(
        JSON.stringify({
          attachmentId: attachment.id,
          projectId: attachment.report.projectId,
          operation: "would import historical reference",
        }),
      );
      continue;
    }
    await prisma.$transaction(async (tx) => {
      await tx.document.create({
        data: {
          id: attachment.id,
          projectId: attachment.report.projectId,
          title: attachment.filename,
          category: "REPORTS",
          currentVersionNo: 1,
          createdAt: attachment.uploadedAt,
        },
      });
      await tx.documentVersion.create({
        data: {
          id: attachment.id,
          documentId: attachment.id,
          versionNo: 1,
          filename: attachment.filename,
          storageKey: attachment.storagePath,
          backend: "SUPABASE",
          state: "READY",
          mimeType: attachment.mimeType,
          fileSize: attachment.fileSize,
          uploadedById: attachment.uploadedById,
          uploadedAt: attachment.uploadedAt,
          sourceAttachmentId: attachment.id,
          operationId: `legacy-${attachment.id}`,
        },
      });
      await tx.reportDocument.create({
        data: { reportId: attachment.reportId, versionId: attachment.id },
      });
      await audit(tx, attachment.id, "DOCUMENT_IMPORTED", {
        attachmentId: attachment.id,
        projectId: attachment.report.projectId,
      });
    });
  }
}
async function copyLegacy() {
  const versions = await prisma.documentVersion.findMany({
    where: { backend: "SUPABASE" },
    include: { document: true },
  });
  if (!apply) {
    console.log(
      JSON.stringify({
        filesToCopy: versions.length,
        bytes: versions.reduce((sum, v) => sum + v.fileSize, 0),
        sourceObjectsRetained: true,
      }),
    );
    return;
  }
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } },
  );
  for (const version of versions) {
    try {
      const { data, error } = await client.storage
        .from("report-attachments")
        .download(version.storageKey);
      if (error || !data) throw new Error("Source object unavailable.");
      if (data.size !== version.fileSize || data.size > 20 * 1024 * 1024)
        throw new Error("Source size mismatch.");
      const bytes = new Uint8Array(await data.arrayBuffer());
      const checksum = hash(bytes);
      const ext = path.extname(version.storageKey).toLowerCase();
      if (
        ![
          ".pdf",
          ".jpg",
          ".jpeg",
          ".png",
          ".webp",
          ".doc",
          ".docx",
          ".xls",
          ".xlsx",
        ].includes(ext)
      )
        throw new Error("Unsupported historical extension.");
      const key = `Projects/${version.document.projectId}/Reports/${version.documentId}/${version.id}${ext}`;
      const stageKey = `Staging/${randomUUID()}.part`;
      const stage = await filePath(stageKey, true);
      await writeFile(stage, bytes, { flag: "wx", mode: 0o600 });
      await scan(stageKey);
      const final = await filePath(key, true);
      try {
        await link(stage, final);
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        await readVerified(key, bytes.length, checksum);
      }
      await unlink(stage);
      await readVerified(key, bytes.length, checksum);
      await prisma.$transaction(async (tx) => {
        await tx.documentVersion.update({
          where: { id: version.id },
          data: {
            storageKey: key,
            backend: "LOCAL",
            sha256: checksum,
            state: "READY",
            failureReason: null,
          },
        });
        await audit(tx, version.documentId, "DOCUMENT_STORAGE_MIGRATED", {
          projectId: version.document.projectId,
          versionId: version.id,
          oldStorageKey: version.storageKey,
          sha256: checksum,
        });
      });
      console.log(JSON.stringify({ versionId: version.id, verified: true }));
    } catch {
      console.error(
        JSON.stringify({
          versionId: version.id,
          verified: false,
          action:
            "Review source availability, permissions and scanner logs. Cloud reference retained.",
        }),
      );
      process.exitCode = 1;
    }
  }
}
/** Read-only interruption inventory. Unreferenced final bytes are retained, never auto-deleted. */
async function reportUnreferencedFiles(versions) {
  const known = new Set(versions.flatMap(v => [v.storageKey, `Staging/${v.id}.part`]));
  const storage = await root();
  let visited = 0, unreferenced = 0;
  async function walk(key, depth) {
    if (depth > 6 || visited >= 10000) return;
    const directory = await filePath(`${key}/inventory.placeholder`).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    if (!directory) return;
    const entries = await readdir(directory, { withFileTypes: true }).catch(error => { if (error.code === "ENOENT") return []; throw error; });
    for (const entry of entries) {
      if (++visited > 10000) break;
      if (entry.isSymbolicLink()) continue;
      const next = `${key}/${entry.name}`;
      if (!/^[A-Za-z0-9_-]+(?:\.[a-z0-9]+)?$/.test(entry.name)) continue;
      if (entry.isDirectory()) await walk(next, depth + 1);
      else if (entry.isFile() && !known.has(next)) {
        unreferenced++;
        if (unreferenced <= 100) console.log(JSON.stringify({ storageKey: next, status: "unreferenced bytes retained; compare database/backup before operator recovery", operation: "read-only" }));
      }
    }
  }
  // root() validates the configured central location; filePath rejects unsafe parents.
  if (!storage) return;
  await walk("Projects", 0); await walk("Staging", 0);
  console.log(JSON.stringify({ unreferencedFiles: unreferenced, inventoryLimited: visited >= 10000, filesDeleted: 0 }));
}

async function reconcile() {
  const versions = await prisma.documentVersion.findMany({
    where: { backend: "LOCAL" },
    include: { document: { include: { project: true } } },
  });
  await reportUnreferencedFiles(versions);
  const recoverId = args.includes("--recover")
    ? args[args.indexOf("--recover") + 1]
    : null;
  const failId = args.includes("--fail")
    ? args[args.indexOf("--fail") + 1]
    : null;
  const failureReason = args.includes("--reason")
    ? args[args.indexOf("--reason") + 1]?.trim()
    : "";
  if (recoverId && failId)
    throw new Error("Choose recovery or abandonment, not both.");
  if (
    failId &&
    (!failureReason ||
      failureReason.startsWith("--") ||
      failureReason.length < 3 ||
      failureReason.length > 1000)
  )
    throw new Error("Abandonment requires --reason with 3–1000 characters.");
  if (
    (recoverId || failId) &&
    !versions.some((v) => v.id === (recoverId || failId))
  )
    throw new Error("Requested local version does not exist.");
  for (const version of versions) {
    if (version.id === failId) {
      if (!["PENDING", "QUARANTINED"].includes(version.state))
        throw new Error(
          "Only an unpublished pending/quarantined upload can be abandoned.",
        );
      console.log(
        JSON.stringify({
          versionId: version.id,
          operation: apply
            ? "abandoned, bytes retained"
            : "would abandon, bytes retained",
        }),
      );
      if (apply)
        await prisma.$transaction(async (tx) => {
          await tx.documentVersion.update({
            where: { id: version.id },
            data: { state: "FAILED", failureReason },
          });
          await audit(tx, version.documentId, "DOCUMENT_UPLOAD_ABANDONED", {
            projectId: version.document.projectId,
            versionId: version.id,
            reason: failureReason,
          });
        });
      continue;
    }
    let available = false;
    let stagingAvailable = false;
    try {
      await readVerified(version.storageKey, version.fileSize, version.sha256);
      available = true;
    } catch {
      /* Report controlled availability below. */
    }
    try {
      await readVerified(
        `Staging/${version.id}.part`,
        version.fileSize,
        version.sha256,
      );
      stagingAvailable = true;
    } catch {
      /* No staged copy. */
    }
    console.log(
      JSON.stringify({
        versionId: version.id,
        state: version.state,
        available,
        stagingAvailable,
      }),
    );
    if (!apply) continue;
    if (version.state === "READY" && !available) {
      await prisma.$transaction(async (tx) => {
        await tx.documentVersion.update({
          where: { id: version.id },
          data: {
            state: "MISSING",
            failureReason: "Reconciliation found a missing or damaged file.",
          },
        });
        await audit(tx, version.documentId, "DOCUMENT_INTEGRITY_FAILED", {
          projectId: version.document.projectId,
          versionId: version.id,
        });
      });
    } else if (version.id === recoverId && (available || stagingAvailable)) {
      if (
        version.document.deletedAt ||
        version.document.project.status === "ARCHIVED" ||
        version.versionNo < version.document.currentVersionNo
      )
        throw new Error(
          "Restore/review the project and version before recovery.",
        );
      const key = available ? version.storageKey : `Staging/${version.id}.part`;
      await scan(key);
      if (!available) {
        await link(
          await filePath(key),
          await filePath(version.storageKey, true),
        );
        await unlink(await filePath(key));
      }
      await prisma.$transaction(async (tx) => {
        await tx.documentVersion.update({
          where: { id: version.id },
          data: { state: "READY", failureReason: null },
        });
        await tx.document.update({
          where: { id: version.documentId },
          data: { currentVersionNo: version.versionNo },
        });
        await audit(tx, version.documentId, "DOCUMENT_UPLOAD_RECOVERED", {
          projectId: version.document.projectId,
          versionId: version.id,
        });
      });
    }
  }
  // Inventory unreferenced final/staged files; operators review rather than delete them.
  const referenced = new Set(versions.map((v) => v.storageKey));
  async function walk(dir, prefix = "") {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const key = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        console.log(JSON.stringify({ unsafeSymlink: key }));
        continue;
      }
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), key);
      else if (!referenced.has(key))
        console.log(
          JSON.stringify({
            unreferencedFile: key,
            action: "retain for review",
          }),
        );
    }
  }
  await walk(await root());
}
async function backup() {
  const versions = await prisma.documentVersion.findMany({
    where: { backend: "LOCAL" },
  });
  const cloudReferences = await prisma.documentVersion.count({
    where: { backend: "SUPABASE" },
  });
  const unmappedAttachments = await prisma.attachment.count({
    where: {
      id: {
        notIn: (
          await prisma.documentVersion.findMany({
            where: { sourceAttachmentId: { not: null } },
            select: { sourceAttachmentId: true },
          })
        ).map((v) => v.sourceAttachmentId),
      },
    },
  });
  if (!apply) {
    console.log(
      JSON.stringify({
        files: versions.length,
        bytes: versions.reduce((sum, v) => sum + v.fileSize, 0),
        pending: versions.filter((v) => v.state !== "READY").length,
        action:
          "Stop writes, configure separate backup destination, then use --apply.",
      }),
    );
    return;
  }
  const sourceRoot = await root();
  const configured = process.env.DOCUMENT_BACKUP_ROOT;
  if (!configured || !path.isAbsolute(configured))
    throw new Error(
      "Configure DOCUMENT_BACKUP_ROOT on a separate protected destination.",
    );
  const backupRoot = await realpath(configured);
  if (
    backupRoot === sourceRoot ||
    backupRoot.startsWith(sourceRoot + path.sep) ||
    sourceRoot.startsWith(backupRoot + path.sep)
  )
    throw new Error("Backup and live repository must be separate trees.");
  const output = path.join(
    backupRoot,
    `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID()}`,
  );
  await mkdir(output, { mode: 0o700 });
  const url = new URL(process.env.DIRECT_URL);
  const pass = url.password;
  const dumpEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(pass),
    PGSSLMODE: url.searchParams.get("sslmode") || "require",
  };
  await run(
    process.env.PG_DUMP_EXECUTABLE || "pg_dump",
    [
      "--format=custom",
      "--schema=public",
      "--file",
      path.join(output, "database.dump"),
    ],
    { env: dumpEnv, timeout: 300000, maxBuffer: 65536 },
  );
  const manifest = [];
  for (const version of versions) {
    let key = version.storageKey;
    let bytes;
    try {
      bytes = await readVerified(key, version.fileSize, version.sha256);
    } catch (error) {
      if (version.state === "READY" || version.state === "MISSING") throw error;
      key = `Staging/${version.id}.part`;
      try {
        bytes = await readVerified(key, version.fileSize, version.sha256);
      } catch {
        manifest.push({ id: version.id, state: version.state, missing: true });
        continue;
      }
    }
    const file = path.join(output, "files", key);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    if (hash(await readFile(file)) !== version.sha256)
      throw new Error("Backup verification failed.");
    manifest.push({
      id: version.id,
      key,
      size: version.fileSize,
      sha256: version.sha256,
      state: version.state,
    });
  }
  await writeFile(
    path.join(output, "manifest.json"),
    JSON.stringify(
      {
        completedAt: new Date().toISOString(),
        files: manifest,
        databaseSha256: hash(
          await readFile(path.join(output, "database.dump")),
        ),
        cloudReferences,
        unmappedAttachments,
        selfContainedDocumentBackup:
          cloudReferences === 0 && unmappedAttachments === 0,
        authProvider:
          "Existing Supabase Auth identities required; not included in public schema dump.",
      },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
  console.log(JSON.stringify({ completed: true, backupDirectory: output }));
}
try {
  if (apply) await actorForWrite();
  if (command === "inventory") await inventory();
  else if (command === "import") await importLegacy();
  else if (command === "copy") await copyLegacy();
  else if (command === "reconcile") await reconcile();
  else if (command === "backup") await backup();
  else throw new Error("Unknown repository command.");
} catch {
  console.error(
    "Repository operation failed. Recovery sets without manifest.json are incomplete. Review configuration, source data, disk availability, database access and local scanner logs. No cloud source objects were deleted.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
