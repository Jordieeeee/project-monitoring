import path from "node:path";

/** Server/operator-only configuration. Never send these values to a browser. */
export function configuredStorageRoot() {
  const primary = process.env.DOCUMENT_STORAGE_ROOT;
  const alias = process.env.LOCAL_UPLOAD_DIR;
  if (primary && alias && path.resolve(primary) !== path.resolve(alias))
    throw new Error("DOCUMENT_STORAGE_ROOT and LOCAL_UPLOAD_DIR must identify the same directory.");
  const root = primary || alias;
  if (!root || !path.isAbsolute(root))
    throw new Error("Configure an absolute DOCUMENT_STORAGE_ROOT or LOCAL_UPLOAD_DIR on the backend PC, then run npm run storage:check -- --init.");
  return root;
}

/**
 * The ClamAV daemon's scanning settings. With `clamdscan` the policy lives in
 * clamd.conf rather than on the command line, and these lines are what
 * `clamscan` is given below, written as clamd.conf directives. deploy/README.md
 * §3 prints them; `npm run storage:check` proves the daemon honours the EICAR
 * and encrypted-archive halves before uploads are enabled.
 */
export const CLAMD_POLICY = [
  "FailIfCvdOlderThan 3",
  "AlertEncrypted yes",
  "AlertExceedsMax yes",
  "MaxFileSize 21M",
  "MaxScanSize 100M",
  "MaxRecursion 16",
  "StreamMaxLength 25M",
];

/** True for ClamAV's daemon client (`clamdscan`, `clamdscan.exe`). */
export function isDaemonScanner(executable) {
  return /^clamdscan(?:\.exe)?$/i.test(path.basename(executable));
}

/**
 * How to scan one staged file. Two supported scanners, chosen by the
 * executable's name:
 *
 *  - `clamscan` (the default). Self-contained, but it loads the whole
 *    signature database for EVERY file: measured 2026-11-20 at ~9.5 s and
 *    ~800 MB of memory per upload, which is most of an upload's wait.
 *  - `clamdscan`, the client of the ClamAV daemon (clamd), which keeps the
 *    signatures loaded: a scan takes milliseconds. The file is STREAMED to the
 *    daemon, so clamd never needs read access to the private storage folder.
 *    The policy flags below cannot be passed to clamdscan; they must be in
 *    clamd.conf (`CLAMD_POLICY`), and DOCUMENT_SCANNER_DATABASE does not apply
 *    (clamd reads `DatabaseDirectory` from its own configuration).
 */
export function scannerConfiguration() {
  const executable = process.env.DOCUMENT_SCANNER_EXECUTABLE;
  if (!executable || !path.isAbsolute(executable))
    throw new Error("Configure DOCUMENT_SCANNER_EXECUTABLE with the absolute path to ClamAV clamscan (or clamdscan) on the backend PC.");
  const database = process.env.DOCUMENT_SCANNER_DATABASE;
  if (database && !path.isAbsolute(database))
    throw new Error("DOCUMENT_SCANNER_DATABASE must be an absolute directory on the backend PC.");
  const config = process.env.DOCUMENT_SCANNER_CONFIG;
  if (isDaemonScanner(executable)) {
    if (database)
      throw new Error("DOCUMENT_SCANNER_DATABASE applies to clamscan only. With clamdscan, set DatabaseDirectory in clamd.conf and leave DOCUMENT_SCANNER_DATABASE empty.");
    if (config && !path.isAbsolute(config))
      throw new Error("DOCUMENT_SCANNER_CONFIG must be the absolute path to clamd.conf on the backend PC.");
    return {
      executable,
      daemon: true,
      args: ["--no-summary", "--infected", "--stream", ...(config ? [`--config-file=${config}`] : [])],
    };
  }
  if (config)
    throw new Error("DOCUMENT_SCANNER_CONFIG applies to clamdscan only. Leave it empty when using clamscan.");
  return {
    executable,
    daemon: false,
    args: [
      "--no-summary", "--infected", "--fail-if-cvd-older-than=3",
      "--alert-encrypted=yes", "--alert-exceeds-max=yes",
      "--max-filesize=21M", "--max-scansize=100M", "--max-recursion=16",
      ...(database ? [`--database=${database}`] : []),
    ],
  };
}
