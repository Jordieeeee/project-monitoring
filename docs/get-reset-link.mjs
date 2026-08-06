// Prints a real, working recovery link without waiting on email delivery.
//
// Uses the admin API's `generateLink`, which returns the same `hashed_token`
// the mailer would have embedded — the token is real and single-use, it just
// skips the inbox. Useful for isolating "is the APP broken" from "is the EMAIL
// template or delivery broken": paste the printed URL directly into a browser.
//
// Run:  node docs/get-reset-link.mjs [email]

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });

const EMAIL = process.argv[2] ?? "danjowjavier@gmail.com";
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const { data, error } = await admin.auth.admin.generateLink({
  type: "recovery",
  email: EMAIL,
});

if (error || !data.properties?.hashed_token) {
  console.error("✗ Could not generate a link:", error?.message);
  process.exit(1);
}

const url = `${SITE}/reset-password?token_hash=${data.properties.hashed_token}&type=recovery`;

console.log("This is a REAL, single-use token — the same as a mailed one.\n");
console.log("Paste this into your browser:\n");
console.log(url);
console.log("\nIt should land on 'Confirm it is you', never on /login.");
