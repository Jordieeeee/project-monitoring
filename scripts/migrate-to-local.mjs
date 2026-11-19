#!/usr/bin/env node
/**
 * Move the database from Supabase onto the office server's PostgreSQL.
 *
 *   node scripts/migrate-to-local.mjs
 *       Read-only. Connects to both databases and reports what the move would
 *       do, or every reason it cannot start.
 *
 *   node scripts/migrate-to-local.mjs --apply --writes-stopped --actor <Admin UUID>
 *       Copies the public schema, applies the outstanding migrations, adopts
 *       the sign-in addresses and issues the actor a one-time reset code.
 *
 * SOURCE_DATABASE_URL is the Supabase database (its direct, non-pooled URL);
 * it is only ever read. DIRECT_URL is the new local database and must be empty.
 * The Supabase project, its Storage and its sign-in records are left exactly as
 * they were, so stopping here and pointing the application back is always
 * possible until Supabase is retired.
 */
import { config } from "dotenv";
import pg from "pg";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import {
  accountCodeExpiry,
  accountCodeLink,
  generateAccountCode,
  hashAccountCode,
  normaliseAccountCode,
} from "../lib/server/auth/account-code.mjs";
import {
  LOCAL_AUTH_MIGRATION,
  countMismatches,
  cutoverRefusals,
  databaseIdentity,
  isLocalDatabaseUrl,
  libpqConnection,
  migrationProblems,
  planEmailAdoptions,
} from "../lib/server/database/cutover-plan.mjs";
import { configureUtcTimestamps } from "../lib/server/database/utc-timestamps.mjs";

// The columns hold UTC; without this the move's audit rows and the first
// reset code are written in this computer's local time.
configureUtcTimestamps(pg);

const run = promisify(execFile);
/** A refusal whose message names no credential and is printed to the operator. */
class OperatorError extends Error {}

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "migrate-to-local.mjs [--apply --writes-stopped --actor <active TWD Admin UUID>]\n" +
      "Without --apply: read-only report of what the move would do, or why it cannot start.\n" +
      "With --apply: pg_dump the public schema from SOURCE_DATABASE_URL, restore it into the empty local DIRECT_URL, " +
      "run prisma migrate deploy, adopt each account's sign-in address, and print a one-time reset code for the actor. " +
      "The source is never written to.",
  );
  process.exit(0);
}
config({ path: ".env.local", quiet: true });

const apply = args.includes("--apply");
const actorId = args.includes("--actor") ? args[args.indexOf("--actor") + 1] : null;

async function main() {
  if (apply && !args.includes("--writes-stopped"))
    throw new OperatorError("Stop the application and supply --writes-stopped before moving the database.");
  if (apply && !actorId) throw new OperatorError("Moving the database requires --actor <active TWD Admin UUID>.");

  const sourceUrl = process.env.SOURCE_DATABASE_URL;
  const targetUrl = process.env.DIRECT_URL;
  if (!sourceUrl) throw new OperatorError("Set SOURCE_DATABASE_URL to the Supabase database's direct URL.");
  if (!targetUrl) throw new OperatorError("Set DIRECT_URL to the new local database.");
  // Checked before connecting anywhere: restoring onto a remote server — Supabase
  // itself included — is the one mistake this script must make impossible.
  if (!isLocalDatabaseUrl(targetUrl))
    throw new OperatorError("The target database must be on this server (localhost). Set DIRECT_URL to the local PostgreSQL.");

  const source = new pg.Client({ connectionString: sourceUrl, connectionTimeoutMillis: 15_000 });
  const target = new pg.Client({ connectionString: targetUrl, connectionTimeoutMillis: 15_000 });
  await source.connect().catch(() => {
    throw new OperatorError("Could not connect to SOURCE_DATABASE_URL.");
  });
  await target.connect().catch(() => {
    throw new OperatorError("Could not connect to DIRECT_URL. Is the local PostgreSQL running, and does the database exist?");
  });

  try {
    // Every source read happens inside one read-only snapshot, so the counts,
    // the addresses and the file references describe a single moment.
    await source.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const facts = await readFacts(source, target, sourceUrl, targetUrl);
    await source.query("COMMIT");

    const refusals = cutoverRefusals(facts);
    const report = {
      source: databaseIdentity(sourceUrl),
      target: databaseIdentity(targetUrl),
      rows: facts.sourceCounts,
      migrationsToApplyOnTarget: facts.pendingMigrations,
      signInAddressesAdopted: facts.emails.adoptions.map(({ id, from, to }) => ({ id, from, to })),
      accountsWithoutSupabaseSignIn: facts.emails.withoutAuth.length,
      supabaseSignInsWithoutAccount: facts.emails.authWithoutProfile,
      accountsNeedingACode: facts.accountsNeedingCode,
      refusals,
    };
    if (!apply || refusals.length > 0) {
      console.log(JSON.stringify(report, null, 2));
      if (refusals.length > 0) process.exitCode = 1;
      else console.log("Read-only. Stop the application, then re-run with --apply --writes-stopped --actor <UUID>.");
      return;
    }

    await copySchema(sourceUrl, targetUrl);

    const targetCounts = await rowCounts(target);
    const mismatches = countMismatches(facts.sourceCounts, targetCounts);
    if (mismatches.length > 0)
      throw new OperatorError(
        `Row counts differ after the restore: ${JSON.stringify(mismatches)}. Writes may not have been stopped. Drop the target database, recreate it empty, and run again.`,
      );

    await migrateTarget(targetUrl);
    const code = await finishOnTarget(target, facts);

    console.log(
      JSON.stringify(
        { ...report, refusals: undefined, restored: true, migrationsApplied: facts.pendingMigrations },
        null,
        2,
      ),
    );
    console.log(
      [
        "",
        "The database is now on this server. Nobody has a password yet.",
        `One-time reset code for ${code.name} (${code.email}), valid until ${code.expiresAt.toISOString()}:`,
        "",
        `    ${code.code}`,
        code.link ? `    ${code.link}` : "    (set NEXT_PUBLIC_SITE_URL to also print a link)",
        "",
        "It is shown once and stored only as a hash. Point DATABASE_URL at this database,",
        "start the application, set a password with this code, then issue codes to everyone",
        "else from Accounts. Supabase has not been changed.",
      ].join("\n"),
    );
  } finally {
    await source.end().catch(() => {});
    await target.end().catch(() => {});
  }
}

async function readFacts(source, target, sourceUrl, targetUrl) {
  const repositoryMigrations = (await readdir("prisma/migrations", { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const { rows: migrationRows } = await source.query(
    "SELECT migration_name, finished_at, rolled_back_at FROM public._prisma_migrations",
  );
  const { unknown, unfinished } = migrationProblems(migrationRows, repositoryMigrations);
  const applied = new Set(migrationRows.filter((row) => row.finished_at).map((row) => row.migration_name));

  const { rows: profiles } = await source.query("SELECT id, email, status, role FROM public.users");
  const { rows: authUsers } = await source.query("SELECT id::text AS id, email FROM auth.users");
  const emails = planEmailAdoptions(profiles, authUsers);

  const {
    rows: [files],
  } = await source.query(`
    SELECT
      (SELECT count(*)::int FROM public.document_versions WHERE backend = 'SUPABASE') AS "cloudReferences",
      (SELECT count(*)::int FROM public.attachments a
         WHERE NOT EXISTS (SELECT 1 FROM public.document_versions v WHERE v."sourceAttachmentId" = a.id)) AS "unmappedAttachments"
  `);

  const { rows: actorRows } = actorId
    ? await source.query(
        `SELECT u.id, u.name, u.email FROM public.users u JOIN public.organizations o ON o.id = u."orgId"
         WHERE u.id = $1 AND u.status = 'ACTIVE' AND u.role = 'ADMIN' AND o.type = 'TWD'`,
        [actorId],
      )
    : { rows: [] };

  const {
    rows: [{ count: targetTables }],
  } = await target.query(
    "SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public'",
  );

  return {
    targetIsLocal: isLocalDatabaseUrl(targetUrl),
    sameDatabase: databaseIdentity(sourceUrl) === databaseIdentity(targetUrl),
    targetTables,
    unknownMigrations: unknown,
    unfinishedMigrations: unfinished,
    sourceHasLocalAuth: applied.has(LOCAL_AUTH_MIGRATION),
    pendingMigrations: repositoryMigrations.filter((name) => !applied.has(name)),
    cloudReferences: files.cloudReferences,
    unmappedAttachments: files.unmappedAttachments,
    emails,
    emailCollisions: emails.collisions,
    // Without --actor the preflight cannot check one, so it does not refuse for it.
    actorIsActiveAdmin: actorId ? actorRows.length === 1 : !apply,
    actor: actorRows[0] ?? null,
    // Only the two roles that can sign in here; retired SLW and viewer accounts never will.
    accountsNeedingCode: profiles.filter(
      (profile) => profile.status !== "DEACTIVATED" && (profile.role === "ADMIN" || profile.role === "GM"),
    ).length,
    sourceCounts: await rowCounts(source),
  };
}

/** Exact row counts for every table in the public schema. */
async function rowCounts(client) {
  const { rows: tables } = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
  );
  const counts = {};
  for (const { table_name: table } of tables) {
    const {
      rows: [{ count }],
    } = await client.query(`SELECT count(*)::int AS count FROM public."${table.replace(/"/g, '""')}"`);
    counts[table] = count;
  }
  return counts;
}

/**
 * pg_dump the public schema and pg_restore it, in one transaction on the
 * target. Owners and grants are dropped: the tables become the target role's,
 * and Supabase's anon/authenticated roles do not exist here. The schema itself
 * already exists in a new database, so its own entry is left out of the restore.
 */
async function copySchema(sourceUrl, targetUrl) {
  const directory = await mkdtemp(path.join(tmpdir(), "twd-cutover-"));
  const dump = path.join(directory, "public.dump");
  const list = path.join(directory, "restore.list");
  const from = libpqConnection(sourceUrl);
  const to = libpqConnection(targetUrl);
  const pgDump = process.env.PG_DUMP_EXECUTABLE || "pg_dump";
  const pgRestore = process.env.PG_RESTORE_EXECUTABLE || "pg_restore";
  try {
    await tool(pgDump, [
      "--format=custom",
      "--schema=public",
      "--no-owner",
      "--no-privileges",
      "--no-publications",
      "--no-subscriptions",
      "--no-comments",
      `--file=${dump}`,
      `--dbname=${from.dbname}`,
    ], from.password, "pg_dump");
    if ((await stat(dump)).size === 0) throw new OperatorError("pg_dump produced an empty file.");

    const { stdout: contents } = await tool(pgRestore, ["--list", dump], "", "pg_restore --list");
    const entries = contents
      .split("\n")
      .filter((line) => !/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\s/.test(line))
      .join("\n");
    await writeFile(list, entries);

    await tool(pgRestore, [
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      "--single-transaction",
      `--use-list=${list}`,
      `--dbname=${to.dbname}`,
      dump,
    ], to.password, "pg_restore");
  } finally {
    // The dump holds every account and record; it does not outlive the move.
    await rm(directory, { recursive: true, force: true });
  }
}

async function tool(executable, toolArgs, password, label) {
  try {
    return await run(executable, toolArgs, {
      env: { PATH: process.env.PATH, PGPASSWORD: password, PGCONNECT_TIMEOUT: "15" },
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const detail = String(error.stderr || error.message || "")
      .replace(/postgres(ql)?:\/\/[^\s]+/g, "<database>")
      .trim()
      .split("\n")
      .slice(-5)
      .join("\n");
    throw new OperatorError(`${label} failed:\n${detail}`);
  }
}

/** The migrations the source never had, local sign-in among them. */
async function migrateTarget(targetUrl) {
  const prisma = path.join("node_modules", ".bin", process.platform === "win32" ? "prisma.cmd" : "prisma");
  try {
    await run(prisma, ["migrate", "deploy"], {
      env: { ...process.env, DIRECT_URL: targetUrl, DATABASE_URL: targetUrl },
      shell: process.platform === "win32",
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    throw new OperatorError(
      `prisma migrate deploy failed on the target:\n${String(error.stdout || "").trim().split("\n").slice(-8).join("\n")}`,
    );
  }
}

/**
 * The only writes this move makes beyond the copy itself, in ONE transaction:
 * each adopted address with its audit row, and the actor's first reset code.
 */
async function finishOnTarget(target, facts) {
  const now = new Date();
  const code = generateAccountCode();
  const expiresAt = accountCodeExpiry("RESET", now);
  const actor = facts.actor;
  // The actor's address is whichever one they will now sign in with.
  const actorEmail = facts.emails.adoptions.find((adoption) => adoption.id === actor.id)?.to ?? actor.email;
  const { rows: orgRows } = await target.query('SELECT "orgId" FROM public.users WHERE id = $1', [actor.id]);
  const orgId = orgRows[0].orgId;
  const audit = (entityType, entityId, action, details) =>
    target.query(
      `INSERT INTO public.activity_logs (id, "userId", "orgId", "entityType", "entityId", action, details, "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [randomUUID(), actor.id, orgId, entityType, entityId, action, JSON.stringify(details), now],
    );

  await target.query("BEGIN");
  try {
    for (const adoption of facts.emails.adoptions) {
      await target.query("UPDATE public.users SET email = $1 WHERE id = $2", [adoption.to, adoption.id]);
      await audit("User", adoption.id, "USER_EMAIL_ADOPTED", {
        email: { from: adoption.from, to: adoption.to },
        reason: "Sign-in moved off Supabase; the address the person signed in with is kept.",
      });
    }

    await target.query(
      `INSERT INTO public.account_codes (id, "userId", purpose, "codeHash", "expiresAt", "issuedById", "createdAt")
       VALUES ($1, $2, 'RESET', $3, $4, $2, $5)`,
      [randomUUID(), actor.id, hashAccountCode(normaliseAccountCode(code)), expiresAt, now],
    );
    await audit("User", actor.id, "PASSWORD_RESET_CODE_ISSUED", {
      email: actorEmail,
      name: actor.name,
      channel: "database-move",
    });
    await audit("Database", "local", "DATABASE_MOVED_TO_LOCAL", {
      rows: facts.sourceCounts,
      migrationsApplied: facts.pendingMigrations,
      addressesAdopted: facts.emails.adoptions.length,
    });
    await target.query("COMMIT");
  } catch (error) {
    await target.query("ROLLBACK").catch(() => {});
    throw error;
  }

  return { code, expiresAt, name: actor.name, email: actorEmail, link: accountCodeLink("RESET", code) };
}

main().catch((error) => {
  if (error instanceof OperatorError) {
    console.error(error.message);
  } else {
    console.error("The move stopped on an unexpected error. Nothing was changed on the source.");
    console.error(String(error?.message ?? error).replace(/postgres(ql)?:\/\/[^\s]+/g, "<database>"));
  }
  process.exitCode = 1;
});
