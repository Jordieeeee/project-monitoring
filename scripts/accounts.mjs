#!/usr/bin/env node
/**
 * Operator account tools, run at the server's console.
 *
 *   node scripts/accounts.mjs list
 *       Read-only: every account, its status and whether it has a password.
 *
 *   node scripts/accounts.mjs issue-code --email <address> --purpose reset|setup --actor <Admin UUID> [--apply]
 *       Without --apply, says what it would do. With it, issues a one-time code
 *       exactly as the Accounts screen does and prints it once.
 *
 * This is the way back in when nobody who can issue codes can sign in — for
 * instance the only administrator forgot their password. It is deliberately a
 * console tool: whoever can run it already controls the server and its
 * database. The actor may therefore be the account itself, which the Accounts
 * screen never allows; the audit row records that it came from the console.
 */
import { config } from "dotenv";
import pg from "pg";
import { randomUUID } from "node:crypto";
import {
  accountCodeExpiry,
  accountCodeLink,
  generateAccountCode,
  hashAccountCode,
  normaliseAccountCode,
} from "../lib/server/auth/account-code.mjs";
import { configureUtcTimestamps } from "../lib/server/database/utc-timestamps.mjs";

// The columns hold UTC; without this a code's expiry and its audit row are
// written in this computer's local time (eight hours ahead in Manila).
configureUtcTimestamps(pg);

class OperatorError extends Error {}

const args = process.argv.slice(2);
const command = args[0];
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

if (!command || args.includes("--help")) {
  console.log(
    "accounts.mjs list\n" +
      "accounts.mjs issue-code --email <address> --purpose reset|setup --actor <active TWD Admin UUID> [--apply]\n" +
      "A reset code is for an ACTIVE account; a setup code for one still waiting to be activated. " +
      "Issuing a code withdraws that account's earlier unused codes of the same kind. Default is read-only.",
  );
  process.exit(0);
}
config({ path: ".env.local", quiet: true });

const PURPOSES = { reset: "RESET", setup: "INVITE" };
const REQUIRED_STATUS = { RESET: "ACTIVE", INVITE: "PENDING_ACTIVATION" };
const SIGN_IN_ROLES = new Set(["ADMIN", "GM", "FINANCE"]);

async function main() {
  if (!process.env.DATABASE_URL) throw new OperatorError("Set DATABASE_URL to the local database.");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15_000 });
  await client.connect().catch(() => {
    throw new OperatorError("Could not connect to DATABASE_URL.");
  });
  try {
    if (command === "list") return await list(client);
    if (command === "issue-code") return await issueCode(client);
    throw new OperatorError(`Unknown command "${command}". Run with --help.`);
  } finally {
    await client.end().catch(() => {});
  }
}

async function list(client) {
  const { rows } = await client.query(`
    SELECT u.id, u.name, u.email, u.role, u.status, o.type AS org,
           u."passwordHash" IS NOT NULL AS "hasPassword", u."lastLogin"
    FROM public.users u JOIN public.organizations o ON o.id = u."orgId"
    ORDER BY u.status, u.name`);
  console.table(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      org: row.org,
      status: row.status,
      password: row.hasPassword ? "set" : "none",
      lastSignIn: row.lastLogin ? row.lastLogin.toISOString() : "never",
    })),
  );
}

async function issueCode(client) {
  const email = String(option("--email") ?? "").trim().toLowerCase();
  const purpose = PURPOSES[option("--purpose")];
  const actorId = option("--actor");
  if (!email) throw new OperatorError("Name the account with --email <address>.");
  if (!purpose) throw new OperatorError("Choose --purpose reset (active account) or --purpose setup (invited account).");
  if (!actorId) throw new OperatorError("Name yourself with --actor <active TWD Admin UUID>; the audit row records it.");

  await client.query("BEGIN");
  try {
    const {
      rows: [target],
    } = await client.query(
      `SELECT u.id, u.name, u.email, u.role, u.status, o.type AS org
       FROM public.users u JOIN public.organizations o ON o.id = u."orgId"
       WHERE lower(u.email) = $1 FOR UPDATE OF u`,
      [email],
    );
    if (!target) throw new OperatorError("No account has that address.");
    if (!SIGN_IN_ROLES.has(target.role) || target.org !== "TWD")
      throw new OperatorError("That is a historical account; it cannot sign in to this system.");
    if (target.status !== REQUIRED_STATUS[purpose])
      throw new OperatorError(
        purpose === "RESET"
          ? `That account is ${target.status}. A reset code is only for an ACTIVE account.`
          : `That account is ${target.status}. A setup code is only for an account still waiting to be activated.`,
      );

    const {
      rows: [actor],
    } = await client.query(
      `SELECT u.id, u."orgId" FROM public.users u JOIN public.organizations o ON o.id = u."orgId"
       WHERE u.id = $1 AND u.status = 'ACTIVE' AND u.role = 'ADMIN' AND o.type = 'TWD'`,
      [actorId],
    );
    // An administrator locked out of their own account is the reason this tool
    // exists, so they may issue themselves a reset code from the console.
    if (!actor) throw new OperatorError("--actor must be an ACTIVE Tanauan Water District administrator.");

    if (!args.includes("--apply")) {
      await client.query("ROLLBACK");
      console.log(
        JSON.stringify({ wouldIssue: purpose, for: { id: target.id, name: target.name, email: target.email }, action: "Re-run with --apply." }),
      );
      return;
    }

    const now = new Date();
    const code = generateAccountCode();
    const expiresAt = accountCodeExpiry(purpose, now);
    if (purpose === "INVITE")
      // As the Accounts screen does, so the register shows when the last code went out.
      await client.query('UPDATE public.users SET "invitedAt" = $2, "invitedById" = $3 WHERE id = $1', [
        target.id,
        now,
        actor.id,
      ]);
    await client.query(
      `UPDATE public.account_codes SET "revokedAt" = $3
       WHERE "userId" = $1 AND purpose = $2 AND "usedAt" IS NULL AND "revokedAt" IS NULL`,
      [target.id, purpose, now],
    );
    await client.query(
      `INSERT INTO public.account_codes (id, "userId", purpose, "codeHash", "expiresAt", "issuedById", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), target.id, purpose, hashAccountCode(normaliseAccountCode(code)), expiresAt, actor.id, now],
    );
    await client.query(
      `INSERT INTO public.activity_logs (id, "userId", "orgId", "entityType", "entityId", action, details, "createdAt")
       VALUES ($1, $2, $3, 'User', $4, $5, $6, $7)`,
      [
        randomUUID(),
        actor.id,
        actor.orgId,
        target.id,
        purpose === "RESET" ? "PASSWORD_RESET_CODE_ISSUED" : "USER_SETUP_CODE_ISSUED",
        JSON.stringify({ email: target.email, name: target.name, channel: "operator-console" }),
        now,
      ],
    );
    await client.query("COMMIT");

    const link = accountCodeLink(purpose, code);
    console.log(
      [
        `${purpose === "RESET" ? "Reset" : "Setup"} code for ${target.name} (${target.email}), valid until ${expiresAt.toISOString()}:`,
        "",
        `    ${code}`,
        link ? `    ${link}` : "    (set NEXT_PUBLIC_SITE_URL to also print a link)",
        "",
        "Shown once; only its hash is stored. Any earlier unused code of this kind no longer works.",
      ].join("\n"),
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

main().catch((error) => {
  console.error(error instanceof OperatorError ? error.message : `Unexpected error: ${error?.message ?? error}`);
  process.exitCode = 1;
});
