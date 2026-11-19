/**
 * What `repository reconcile --apply` does to one LOCAL version, decided only
 * from what was observed on disk. Pure, so the rule is tested without a
 * database; `scripts/repository.mjs` performs whatever this returns.
 *
 *  - mark-missing: recorded as READY, but its bytes are absent or wrong.
 *  - restore:      recorded as MISSING, and its bytes once again match the
 *                  size and SHA-256 recorded at upload. Those bytes were
 *                  scanned before they were first published, so no rescan is
 *                  needed, and this applies to older versions as well as the
 *                  current one. `currentVersionNo` is never changed.
 *  - recover:      the operator named this pending or quarantined upload with
 *                  --recover and its bytes are present (final or staged).
 *  - none:         nothing to change.
 *
 * A checksum is never rewritten to match the bytes; only bytes that match the
 * original checksum come back.
 */
export function reconcileDecision({ state, available, stagingAvailable, isRecoverTarget }) {
  if (state === "READY" && !available) return "mark-missing";
  if (state === "MISSING" && available) return "restore";
  if (isRecoverTarget && (available || stagingAvailable)) return "recover";
  return "none";
}

/**
 * An unmounted drive usually leaves its empty mount-point directory behind,
 * which passes every check on the root itself. Reconciling against it would
 * mark every file MISSING. A repository that has local versions but no
 * `Projects` folder has lost its volume, not its files.
 */
export function volumeLooksAbsent({ localVersionCount, projectsFolderPresent }) {
  return localVersionCount > 0 && !projectsFolderPresent;
}
