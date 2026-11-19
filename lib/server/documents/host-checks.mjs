/**
 * Pure helpers for `npm run storage:check` on the backend PC. Kept out of the
 * script so the rules are tested on any OS; the script runs the commands.
 */

/**
 * Well-known Windows SIDs that would let ordinary accounts read or change the
 * repository directly, bypassing the application's authorization and audit.
 * SIDs rather than names because account names are localised.
 */
export const BROAD_WINDOWS_SIDS = Object.freeze({
  "S-1-1-0": "Everyone",
  "S-1-5-7": "Anonymous",
  "S-1-5-4": "Interactive users",
  "S-1-5-11": "Authenticated Users",
  "S-1-5-32-545": "Users",
  "S-1-5-32-546": "Guests",
});

/**
 * Lists the SID of every Allow entry (inherited ones included) on the folder in
 * `$env:TWD_ACL_PATH`. The path travels in the environment, never in the
 * command text, so no folder name can change what PowerShell runs.
 */
export const WINDOWS_ACL_SCRIPT =
  "(Get-Acl -LiteralPath $env:TWD_ACL_PATH).Access | Where-Object { $_.AccessControlType -eq 'Allow' } | " +
  "ForEach-Object { $r = $_.IdentityReference; try { $r.Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { 'UNRESOLVED' } }";

/** Names of the broad groups present in the script's output, deduplicated. */
export function broadAccessFromSids(stdout) {
  const sids = String(stdout).split(/\r?\n/).map((line) => line.trim());
  return [...new Set(sids.filter((sid) => Object.hasOwn(BROAD_WINDOWS_SIDS, sid)))].map(
    (sid) => BROAD_WINDOWS_SIDS[sid],
  );
}

/** The command an operator runs to make the folder private to the service account. */
export function windowsAclRemedy(directory, serviceAccount = "<backend service account>") {
  return `icacls "${directory}" /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "${serviceAccount}:(OI)(CI)M"`;
}

/** Error codes a filesystem without hard links (exFAT, FAT32, some network shares) returns. */
export function hardLinksUnsupported(code) {
  return ["EPERM", "ENOTSUP", "ENOSYS", "EOPNOTSUPP", "EINVAL", "EXDEV"].includes(code);
}

export const HARD_LINK_MESSAGE =
  "This volume does not support hard links, which uploads need to publish files without ever overwriting one. Use an NTFS (Windows), APFS (macOS) or ext4 (Linux) volume, not exFAT/FAT32 or a network share.";
