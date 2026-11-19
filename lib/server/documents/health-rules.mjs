/**
 * Thresholds for `npm run repository -- health`, the daily read-only check on
 * the backend PC. Pure, so each rule is tested; the script gathers the facts.
 * Every problem is a sentence an office administrator can act on.
 */

export const HEALTH_LIMITS = Object.freeze({
  /** Nightly backups: one missed night is tolerated, two is a problem. */
  backupMaxAgeHours: 36,
  /** Uploads stop when signatures pass 3 days (`--fail-if-cvd-older-than=3`); warn a day early. */
  signatureMaxAgeDays: 2,
  /** Warn while there is still room for the reserve twice over. */
  freeSpaceFactor: 2,
  /** A pending upload or description job older than this is stuck, not slow. */
  stuckAfterMinutes: 60,
});

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MIB = 1024 * 1024;

/**
 * @param {{
 *   now: Date,
 *   backupDestinationAvailable?: boolean,
 *   lastBackupAt: Date | null,
 *   signaturesBuiltAt: Date | null,
 *   storageFreeBytes: number,
 *   reserveBytes: number,
 *   backupFreeBytes: number | null,
 *   nextBackupBytes: number,
 *   missing: number, quarantined: number, stuckUploads: number, stuckDescriptions: number,
 * }} facts
 * @returns {string[]}
 */
export function healthProblems(facts, limits = HEALTH_LIMITS) {
  const problems = [];
  const now = facts.now.getTime();
  if (facts.backupDestinationAvailable === false) problems.push("The backup drive is not connected, or DOCUMENT_BACKUP_ROOT is not set. Connect the drive so tonight's backup can run.");
  else if (!facts.lastBackupAt) problems.push("No complete backup was found on the backup drive. Run the backup job and check its log.");
  else if (now - facts.lastBackupAt.getTime() > limits.backupMaxAgeHours * HOUR)
    problems.push(`The newest complete backup is ${Math.floor((now - facts.lastBackupAt.getTime()) / HOUR)} hours old. Check that the backup drive is connected and the nightly job ran.`);
  if (!facts.signaturesBuiltAt) problems.push("The malware-signature date could not be read. Run freshclam and npm run storage:check.");
  else if (now - facts.signaturesBuiltAt.getTime() > limits.signatureMaxAgeDays * DAY)
    problems.push(`Malware signatures are ${Math.floor((now - facts.signaturesBuiltAt.getTime()) / DAY)} days old; uploads stop after 3 days. Check the freshclam update task and the Internet connection.`);
  if (facts.storageFreeBytes < facts.reserveBytes * limits.freeSpaceFactor)
    problems.push(`Document storage has ${Math.floor(facts.storageFreeBytes / MIB)} MiB free; uploads stop at ${Math.floor(facts.reserveBytes / MIB)} MiB. Free space or move storage to a larger volume.`);
  if (facts.backupFreeBytes !== null && facts.backupFreeBytes < facts.nextBackupBytes)
    problems.push(`The backup drive has ${Math.floor(facts.backupFreeBytes / MIB)} MiB free but the next backup needs about ${Math.ceil(facts.nextBackupBytes / MIB)} MiB. Run prune or replace the drive.`);
  if (facts.missing) problems.push(`${facts.missing} document version(s) are marked missing. Restore them from backup, then run repository reconcile.`);
  if (facts.quarantined) problems.push(`${facts.quarantined} upload(s) are awaiting review after a failed safety check or interruption. Run repository reconcile.`);
  if (facts.stuckUploads) problems.push(`${facts.stuckUploads} upload(s) have been pending for over ${limits.stuckAfterMinutes} minutes. Run repository reconcile.`);
  if (facts.stuckDescriptions) problems.push(`${facts.stuckDescriptions} automatic description(s) have waited over ${limits.stuckAfterMinutes} minutes. Check that the description worker service is running.`);
  return problems;
}

/** `clamscan --version` prints e.g. "ClamAV 1.5.4/28150/Sun Oct 11 14:26:01 2026" (local time). */
export function signatureDateFromVersion(output) {
  const parts = String(output).trim().split("/");
  if (parts.length < 3) return null;
  const date = new Date(parts.slice(2).join("/").trim());
  return Number.isNaN(date.getTime()) ? null : date;
}
