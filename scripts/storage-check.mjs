#!/usr/bin/env node
/** Safe backend setup/self-test. Does not access application data or its database. */
import { config } from "dotenv";
import { access, lstat, mkdir, realpath, mkdtemp, writeFile, readFile, link, rm } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CLAMD_POLICY, configuredStorageRoot, scannerConfiguration } from "../lib/server/documents/runtime.mjs";
import {
  WINDOWS_ACL_SCRIPT,
  broadAccessFromSids,
  windowsAclRemedy,
  hardLinksUnsupported,
  HARD_LINK_MESSAGE,
} from "../lib/server/documents/host-checks.mjs";
const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("storage-check [--init]: verifies backend storage permissions, atomic no-overwrite writes, clean-file scanning, and EICAR and encrypted-archive rejection. --init creates a configured private root outside the application. No application database access or historical file changes.");
  process.exit(0);
}
config({ path: ".env.local", quiet: true });
const run = promisify(execFile);
/** `zip -P` of a 6-byte text file ("hello\n"): inert, but encrypted. */
const ENCRYPTED_ZIP = "UEsDBAoACQAAAEVqdF0gMDo2EgAAAAYAAAAFABwAdC50eHRVVAkAAxHY/2qD2P9qdXgLAAEE9QEAAAQAAAAAQnlm9dmvxo2lDimZfkVrJjCRUEsHCCAwOjYSAAAABgAAAFBLAQIeAwoACQAAAEVqdF0gMDo2EgAAAAYAAAAFABgAAAAAAAEAAACAgQAAAAB0LnR4dFVUBQADEdj/anV4CwABBPUBAAAEAAAAAFBLBQYAAAAAAQABAEsAAABhAAAAAAA=";
let probe;
try {
  const configured = configuredStorageRoot();
  const code = await realpath(process.cwd());
  const parent = await realpath(path.dirname(configured));
  const requested = path.join(parent, path.basename(configured));
  if (requested === code || requested.startsWith(code + path.sep)) throw new Error("Storage must be outside the application directory.");
  if (args.includes("--init")) await mkdir(requested, { mode: 0o700 }).catch(e => { if (e.code !== "EEXIST") throw e; });
  const info = await lstat(requested);
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("Storage root must be a real directory.");
  const root = await realpath(requested);
  await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
  if (process.platform !== "win32" && (info.mode & 0o077)) throw new Error("Restrict the storage root to the backend service account (chmod 700), then retry.");
  if (process.platform === "win32") {
    // POSIX modes mean nothing on NTFS; the ACL is what keeps people out.
    let broad;
    try {
      const { stdout } = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_ACL_SCRIPT], {
        env: { ...process.env, TWD_ACL_PATH: root }, timeout: 30000, maxBuffer: 65536, windowsHide: true,
      });
      broad = broadAccessFromSids(stdout);
    } catch {
      throw new Error(`Could not read the storage folder's permissions. Check them with: icacls "${root}"`);
    }
    if (broad.length) throw new Error(`The storage folder grants access to ${broad.join(", ")}. Make it private to the backend service account, SYSTEM and Administrators, for example: ${windowsAclRemedy(root)}`);
  }
  probe = await mkdtemp(path.join(root, "storage-probe-"));
  const clean = path.join(probe, "clean.pdf");
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF");
  await writeFile(clean, pdf, { mode: 0o600, flag: "wx" });
  const immutable = path.join(probe, "immutable.pdf");
  try { await link(clean, immutable); }
  catch (e) { if (hardLinksUnsupported(e.code)) throw new Error(HARD_LINK_MESSAGE); throw e; }
  let refused = false;
  try { await link(clean, immutable); } catch (e) { if (e.code !== "EEXIST") throw e; refused = true; }
  if (!refused || !(await readFile(immutable)).equals(pdf)) throw new Error("Atomic immutable-file test failed.");
  const scanner = scannerConfiguration();
  await access(scanner.executable, constants.X_OK);
  const scan = file => run(scanner.executable, [...scanner.args, "--", file], { timeout: 60000, maxBuffer: 65536, windowsHide: true });
  await scan(clean);
  const infected = path.join(probe, "antivirus-test.txt");
  // Inert industry-standard antivirus test string, not executable malware.
  await writeFile(infected, 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', { mode: 0o600, flag: "wx" });
  let detected = false;
  try { await scan(infected); } catch (e) { if (e.code !== 1) throw e; detected = true; }
  if (!detected) throw new Error("Scanner failed to reject the EICAR antivirus test. Uploads must not be enabled with this scanner.");
  // A password-protected ZIP holding one harmless line of text. Its contents
  // cannot be inspected, so policy says it must be refused. With clamscan the
  // app passes --alert-encrypted itself; with clamdscan only clamd.conf can
  // (CLAMD_POLICY), and this is what proves it was set.
  const encrypted = path.join(probe, "encrypted-test.zip");
  await writeFile(encrypted, Buffer.from(ENCRYPTED_ZIP, "base64"), { mode: 0o600, flag: "wx" });
  let refusedEncrypted = false;
  try { await scan(encrypted); } catch (e) { if (e.code !== 1) throw e; refusedEncrypted = true; }
  if (!refusedEncrypted)
    throw new Error(scanner.daemon
      ? `clamd accepted an encrypted archive it cannot inspect. Add these lines to clamd.conf, restart the ClamAV daemon, then retry:\n  ${CLAMD_POLICY.join("\n  ")}`
      : "The scanner accepted an encrypted archive it cannot inspect. Uploads must not be enabled with this scanner.");
  console.log(`PASS: private storage, atomic no-overwrite writes, clean PDF scan, EICAR and encrypted-archive rejection (${scanner.daemon ? "ClamAV daemon, clamdscan" : "clamscan"}). All probe files removed. Backend storage is ready; restart the application after changing environment configuration.`);
} catch (e) {
  if (e.code === "EEXIST" && args.includes("--init")) console.error("The storage root already exists. Run npm run storage:check without --init.");
  else console.error("Storage check failed:", e.message);
  process.exitCode = 1;
} finally {
  if (probe) await rm(probe, { recursive: true, force: true });
}
