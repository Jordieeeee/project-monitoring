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

export function scannerConfiguration() {
  const executable = process.env.DOCUMENT_SCANNER_EXECUTABLE;
  if (!executable || !path.isAbsolute(executable))
    throw new Error("Configure DOCUMENT_SCANNER_EXECUTABLE with the absolute path to ClamAV clamscan on the backend PC.");
  const database = process.env.DOCUMENT_SCANNER_DATABASE;
  if (database && !path.isAbsolute(database))
    throw new Error("DOCUMENT_SCANNER_DATABASE must be an absolute directory on the backend PC.");
  return {
    executable,
    args: [
      "--no-summary", "--infected", "--fail-if-cvd-older-than=3",
      "--alert-encrypted=yes", "--alert-exceeds-max=yes",
      "--max-filesize=21M", "--max-scansize=100M", "--max-recursion=16",
      ...(database ? [`--database=${database}`] : []),
    ],
  };
}
