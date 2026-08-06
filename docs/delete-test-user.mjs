// Removes the disposable recovery-test account created by make-test-user.mjs.
//
// Order matters: activity_logs and users reference the account, and every FK in
// this schema is ON DELETE RESTRICT, so the audit rows go first, then the
// application row, then the auth user.
//
// Run:  node docs/delete-test-user.mjs

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local" });

const EMAIL = "danjowjavier@gmail.com";

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const client = new pg.Client({ connectionString: process.env.DIRECT_URL });
await client.connect();

const { rows } = await client.query(
  `select id from public.users where lower(email) = lower($1)`,
  [EMAIL],
);

for (const { id } of rows) {
  const logs = await client.query(
    `delete from public.activity_logs where "userId" = $1`,
    [id],
  );
  console.log(`deleted ${logs.rowCount} activity log row(s) for ${id}`);
  await client.query(`delete from public.users where id = $1`, [id]);
  console.log("deleted app user row");

  const { error } = await admin.auth.admin.deleteUser(id);
  console.log(error ? `auth delete failed: ${error.message}` : "deleted auth user");
}

if (rows.length === 0) console.log("nothing to delete — no app row for", EMAIL);

await client.end();
