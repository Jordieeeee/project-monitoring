// Creates a disposable test account for exercising password recovery by hand.
// Auth user + matching public.users row (same id), so the audit path runs.
// Delete with delete-test-user.mjs when finished.

import { randomBytes } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local" });

const EMAIL = "danjowjavier@gmail.com";

/*
  🔴 GENERATED, NOT HARDCODED, and printed once to the terminal.

  This grants GM access to the live database — every project, every report,
  every approval. A literal in a tracked file is a working credential to a
  government system of record sitting in git history for good, which is exactly
  what CLAUDE.md §7.9 forbids. Generating it means the repo never holds it and
  re-running simply issues a new one.
*/
const TEMP_PASSWORD = `Twd-${randomBytes(12).toString("base64url")}-2026`;

const TWD_ORG = "8ba8c998-dca5-4e94-8aa0-aac30a7fbcc9";

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

// Reuse the auth user if a previous run already made one.
const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
let user = list?.users?.find((u) => u.email?.toLowerCase() === EMAIL);

if (user) {
  console.log("auth user already exists, resetting its password:", user.id);
  await admin.auth.admin.updateUserById(user.id, {
    password: TEMP_PASSWORD,
    email_confirm: true,
  });
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: TEMP_PASSWORD,
    email_confirm: true, // skip the confirmation mail; this is a test account
  });
  if (error) throw new Error(`createUser failed: ${error.message}`);
  user = data.user;
  console.log("auth user created:", user.id);
}

const client = new pg.Client({ connectionString: process.env.DIRECT_URL });
await client.connect();

await client.query(
  `insert into public.users (id, "orgId", name, email, role, "isActive", "createdAt")
   values ($1, $2, $3, $4, 'GM', true, now())
   on conflict (id) do update
     set "orgId" = excluded."orgId",
         name    = excluded.name,
         email   = excluded.email,
         role    = excluded.role,
         "isActive" = true`,
  [user.id, TWD_ORG, "Recovery Test Account", EMAIL],
);

const { rows } = await client.query(
  `select u.id, u.email, u.role, u."isActive", o.name as org
     from public.users u join public.organizations o on o.id = u."orgId"
    where u.id = $1`,
  [user.id],
);
await client.end();

console.log("\napp user row:", rows[0]);
console.log("\n  sign in with:", EMAIL, "/", TEMP_PASSWORD);
