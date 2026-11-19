/**
 * Rules for moving the database from Supabase onto the office server.
 *
 * Plain `.mjs` with no database access, so `scripts/migrate-to-local.mjs` can
 * use it and the unit tests can state it. Everything here answers "may the move
 * go ahead, and what exactly will it change?" from facts the script has already
 * read; nothing here reads or writes.
 */

/** The migration that introduces local sign-in. Supabase never has it applied. */
export const LOCAL_AUTH_MIGRATION = "20261019090000_local_authentication";

/** Tables whose rows are not District records and need not match after the copy. */
export const NOT_COMPARED = new Set(["_prisma_migrations"]);

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** True when a PostgreSQL URL points at this machine. The target must. */
export function isLocalDatabaseUrl(url) {
  try {
    const parsed = new URL(url);
    return /^postgres(ql)?:$/.test(parsed.protocol) && LOCAL_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/** Host, port and database name, which together say "the same database". */
export function databaseIdentity(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.toLowerCase()}:${parsed.port || "5432"}/${decodeURIComponent(parsed.pathname.slice(1))}`;
  } catch {
    return null;
  }
}

/**
 * A URL libpq tools accept, with the password moved out of it so it never
 * appears in a process listing. Prisma-only parameters (`pgbouncer`,
 * `connection_limit`, …) are dropped because pg_dump rejects them.
 */
export function libpqConnection(url) {
  const parsed = new URL(url);
  const password = decodeURIComponent(parsed.password);
  parsed.password = "";
  for (const key of [...parsed.searchParams.keys()]) {
    if (key !== "sslmode") parsed.searchParams.delete(key);
  }
  return { dbname: parsed.toString(), password };
}

/**
 * What the source's migration history says about whether this checkout can
 * take it over. Missing migrations are fine (`prisma migrate deploy` applies
 * them on the target). Unknown or unfinished ones are not: the first means the
 * checkout is older than the database, the second that a migration broke
 * half-way on the source.
 */
export function migrationProblems(sourceRows, repositoryMigrations) {
  const known = new Set(repositoryMigrations);
  const unknown = sourceRows.filter((row) => !known.has(row.migration_name)).map((row) => row.migration_name);
  const unfinished = sourceRows
    .filter((row) => !row.finished_at && !row.rolled_back_at)
    .map((row) => row.migration_name);
  return { unknown, unfinished };
}

function canonicalEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * Which sign-in address each account keeps.
 *
 * The profile table and Supabase's auth table disagree on every seeded account,
 * and people sign in with the AUTH address. After the move the profile column
 * is the only address there is, so it adopts the auth one. Accounts with no
 * auth row keep theirs. Two accounts ending up with one address is refused,
 * because the unique index would refuse it anyway, half-way through.
 */
export function planEmailAdoptions(profiles, authUsers) {
  const authById = new Map(authUsers.map((user) => [user.id, canonicalEmail(user.email)]));
  const profileIds = new Set(profiles.map((profile) => profile.id));

  const adoptions = [];
  const withoutAuth = [];
  const finalEmail = new Map();
  for (const profile of profiles) {
    const current = canonicalEmail(profile.email);
    const auth = authById.get(profile.id);
    if (!auth) {
      withoutAuth.push(profile.id);
      finalEmail.set(profile.id, current);
    } else {
      finalEmail.set(profile.id, auth);
      if (auth !== current) adoptions.push({ id: profile.id, from: profile.email, to: auth });
    }
  }

  const holders = new Map();
  for (const [id, email] of finalEmail) holders.set(email, [...(holders.get(email) ?? []), id]);
  const collisions = [...holders].filter(([, ids]) => ids.length > 1).map(([email, ids]) => ({ email, ids }));

  const authWithoutProfile = authUsers.filter((user) => !profileIds.has(user.id)).length;
  return { adoptions, withoutAuth, collisions, authWithoutProfile };
}

/**
 * Every reason the move must not start. Empty means it may.
 *
 * Each sentence names the fix, because the operator reading it is standing in
 * front of the server with writes stopped.
 */
export function cutoverRefusals(facts) {
  const refusals = [];
  if (!facts.targetIsLocal)
    refusals.push("The target database must be on this server (localhost). Set DIRECT_URL to the local PostgreSQL.");
  if (facts.sameDatabase) refusals.push("SOURCE_DATABASE_URL and DIRECT_URL name the same database.");
  if (facts.targetTables > 0)
    refusals.push(
      `The target database already has ${facts.targetTables} table(s). Restore into a new, empty database.`,
    );
  if (facts.unknownMigrations.length > 0)
    refusals.push(
      `The source has migrations this checkout does not know (${facts.unknownMigrations.join(", ")}). Update the checkout first.`,
    );
  if (facts.unfinishedMigrations.length > 0)
    refusals.push(
      `A migration did not finish on the source (${facts.unfinishedMigrations.join(", ")}). Resolve it there first.`,
    );
  if (facts.sourceHasLocalAuth)
    refusals.push(`The source already has ${LOCAL_AUTH_MIGRATION} applied; it is not the Supabase database this move expects.`);
  if (facts.cloudReferences > 0 || facts.unmappedAttachments > 0)
    refusals.push(
      `${facts.cloudReferences} document version(s) still point at Supabase Storage and ${facts.unmappedAttachments} attachment(s) are not imported. Run "repository import" and "repository copy" against the source first.`,
    );
  if (facts.emailCollisions.length > 0)
    refusals.push(
      `Adopting the sign-in addresses would give one address to several accounts (${facts.emailCollisions
        .map((collision) => collision.email)
        .join(", ")}). Decide which account keeps it, then retry.`,
    );
  if (!facts.actorIsActiveAdmin)
    refusals.push("--actor must be the id of an ACTIVE Tanauan Water District administrator in the source database.");
  return refusals;
}

/** Tables whose row counts differ between source and target after the restore. */
export function countMismatches(sourceCounts, targetCounts) {
  const mismatches = [];
  for (const [table, source] of Object.entries(sourceCounts)) {
    if (NOT_COMPARED.has(table)) continue;
    const target = targetCounts[table];
    if (target !== source) mismatches.push({ table, source, target: target ?? null });
  }
  return mismatches;
}
