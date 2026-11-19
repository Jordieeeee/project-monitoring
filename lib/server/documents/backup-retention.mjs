/**
 * Which backup sets to keep. Pure, so the policy is tested without a disk;
 * `scripts/repository.mjs prune` deletes only what this does not keep.
 */

/** `repository backup` names each set `<ISO time with ':' as '-'>-<uuid>`. */
export const BACKUP_SET_NAME =
  /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.(\d{3})Z-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** When a set was started, from its name, or null for anything that is not a backup set. */
export function backupSetTime(name) {
  const match = BACKUP_SET_NAME.exec(name);
  if (!match) return null;
  const time = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`);
  return Number.isNaN(time.getTime()) ? null : time;
}

/** 14 daily, 8 weekly and 12 monthly sets: roughly a year of history on one drive. */
export const DEFAULT_RETENTION = Object.freeze({ daily: 14, weekly: 8, monthly: 12 });

const dayKey = (time) => time.toISOString().slice(0, 10);
const monthKey = (time) => time.toISOString().slice(0, 7);
function weekKey(time) {
  // ISO-8601 week: the week belongs to the year of its Thursday.
  const day = new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  return `${day.getUTCFullYear()}-W${Math.ceil(((day.getTime() - yearStart) / 86400000 + 1) / 7)}`;
}

/**
 * Names of the complete sets to keep: the newest set of each of the most recent
 * `daily` days, `weekly` ISO weeks and `monthly` months that have one, plus the
 * newest set unconditionally. Everything else may be pruned.
 *
 * @param {{ name: string, time: Date }[]} sets complete sets only (manifest present)
 * @param {{ daily: number, weekly: number, monthly: number }} [policy]
 * @returns {Set<string>}
 */
export function retainedBackupSets(sets, policy = DEFAULT_RETENTION) {
  const newestFirst = [...sets].sort((a, b) => b.time.getTime() - a.time.getTime() || (a.name < b.name ? 1 : -1));
  const keep = new Set(newestFirst.slice(0, 1).map((set) => set.name));
  for (const [bucketOf, limit] of [[dayKey, policy.daily], [weekKey, policy.weekly], [monthKey, policy.monthly]]) {
    const buckets = new Set();
    for (const set of newestFirst) {
      const bucket = bucketOf(set.time);
      if (buckets.has(bucket)) continue;
      if (buckets.size >= limit) break;
      buckets.add(bucket);
      keep.add(set.name);
    }
  }
  return keep;
}
