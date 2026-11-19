/**
 * Make a `pg` module write and read `timestamp without time zone` as UTC.
 *
 * Every timestamp column in this schema is `timestamp(3)` WITHOUT a time zone,
 * and the application (through Prisma) stores UTC in them. Plain `pg` does
 * not: it sends a Date as the machine's local wall-clock time, with an offset
 * PostgreSQL discards for this column type, and parses a stored value back as
 * local time. On a computer set to Asia/Manila that wrote every row an operator
 * script made eight hours ahead — the database move's audit rows sorted above
 * newer activity, and a 24-hour code stayed valid for 32 — and printed every
 * time it read eight hours behind.
 *
 * Plain `.mjs` so the console scripts can use it; it takes the `pg` module
 * rather than importing it so a test can hand it the real one. Call it once,
 * before the first query. It changes process-wide defaults, which is why only
 * `scripts/accounts.mjs` and `scripts/migrate-to-local.mjs` call it: the
 * application goes through Prisma's adapter, which already stores UTC, and
 * these defaults are not to be changed underneath it.
 */

/** PostgreSQL's type OID for `timestamp without time zone`. */
export const TIMESTAMP_WITHOUT_TIME_ZONE_OID = 1114;

/**
 * @param {{
 *   defaults: { parseInputDatesAsUTC?: boolean },
 *   types: { setTypeParser(oid: number, parse: (value: string) => unknown): void },
 * }} pg the `pg` module's default export
 */
export function configureUtcTimestamps(pg) {
  pg.defaults.parseInputDatesAsUTC = true;
  pg.types.setTypeParser(TIMESTAMP_WITHOUT_TIME_ZONE_OID, parseUtcTimestamp);
}

/** "2026-11-19 06:24:20.066", as PostgreSQL prints the column, → that instant in UTC. */
export function parseUtcTimestamp(value) {
  return new Date(`${value.replace(" ", "T")}Z`);
}
