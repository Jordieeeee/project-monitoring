// Sends one real recovery email and reports what actually happened.
//
// WHY THIS EXISTS. `requestPasswordReset` deliberately shows the same success
// panel whatever the outcome, so an attacker cannot tell a real account from an
// unknown one (see lib/server/auth/actions.ts). The cost of that is a silent
// operational failure: a bad SMTP sender, an unverified domain or a dead API
// key all look, from the browser, exactly like a link on its way.
//
// This script calls the same Supabase endpoint the action calls, and prints the
// raw result instead of hiding it. It is an OPERATOR tool — never wire this
// output into a screen a user can see.
//
// Run:  node docs/check-smtp.mjs [email]

import { config } from "dotenv";

config({ path: ".env.local" });

const EMAIL = process.argv[2] ?? "danjowjavier@gmail.com";
const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!SITE) {
  console.error("✗ NEXT_PUBLIC_SITE_URL is not set in .env.local");
  process.exit(1);
}

console.log(`→ requesting a recovery email for ${EMAIL}`);
console.log(`  redirect_to: ${SITE}/reset-password\n`);

/*
  Raw fetch rather than supabase-js.

  `resetPasswordForEmail` reports a 500 from GoTrue as an AuthApiError whose
  `message` is an empty object — the SMTP failure that caused it never reaches
  the caller. That is fine for the app (which must not show it anyway) and
  useless for diagnosis, which is the whole point of this script. Hitting the
  endpoint directly gives GoTrue's response body, and that body is where the
  provider's actual refusal is written.
*/
const started = Date.now();
const response = await fetch(
  `${URL_BASE}/auth/v1/recover?redirect_to=${encodeURIComponent(`${SITE}/reset-password`)}`,
  {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL }),
  },
);
const ms = Date.now() - started;
const body = await response.text();

if (response.ok) {
  console.log(`✓ Supabase accepted the send in ${ms}ms (HTTP ${response.status}).`);
  console.log("  The mail is queued. If it does not arrive, the problem is now");
  console.log("  downstream: spam filtering, or the sending domain's reputation.");
  process.exit(0);
}

let parsed = {};
try {
  parsed = JSON.parse(body);
} catch {
  /* body is not JSON; the raw text below is what there is */
}

const text = `${body} ${parsed.error_code ?? ""}`.toLowerCase();

console.error(`✗ FAILED after ${ms}ms`);
console.error(`  HTTP:   ${response.status}`);
console.error(`  code:   ${parsed.error_code ?? parsed.code ?? "—"}`);
console.error(`  raw:    ${(parsed.msg ?? parsed.message ?? body).slice(0, 400)}\n`);

// The failures actually seen on this project, each with the fix rather than a
// restatement of the error.
if (text.includes("not verified") || text.includes("domain is not verified")) {
  console.error("DIAGNOSIS: the SMTP sender is on a domain your provider has not verified.");
  console.error("           Supabase connected to the provider fine — the PROVIDER refused");
  console.error("           the From address. No code change can bypass this.\n");
  console.error("FIX, fastest:  Supabase → Authentication → Emails → SMTP Settings");
  console.error("               Sender email  →  onboarding@resend.dev");
  console.error("               (Resend's shared sender. Delivers ONLY to the address on");
  console.error("                your own Resend account.)\n");
  console.error("FIX, proper:   Verify a domain at https://resend.com/domains (add its DNS");
  console.error("               records), then use a sender on that domain.");
} else if (text.includes("rate limit") || response.status === 429) {
  console.error("DIAGNOSIS: rate limited. If custom SMTP is NOT configured this is the");
  console.error("           built-in mailer's handful-per-hour cap.\n");
  console.error("FIX: configure custom SMTP, then raise Authentication → Rate Limits →");
  console.error("     'Emails per hour'.");
} else if (text.includes("invalid") && text.includes("email")) {
  console.error("DIAGNOSIS: Supabase rejected the address itself. It 400s on some domains,");
  console.error("           including @example.com. Use a real, deliverable address.");
} else if (response.status === 500) {
  /*
    GoTrue deliberately does not return the provider's message to an
    unauthenticated caller — the public body is only "Error sending recovery
    email". The provider's actual refusal is written to the auth log, so that
    is where this points rather than pretending to know.
  */
  console.error("DIAGNOSIS: Supabase reached your SMTP provider and the PROVIDER refused");
  console.error("           the message. GoTrue does not return the provider's reason to");
  console.error("           an anonymous caller, so the detail is only in the log.\n");
  console.error("READ IT AT: Supabase → Logs → Auth, filter for 'gomail'.");
  console.error("            The line looks like:");
  console.error("              gomail: could not send email 1: 550 \"...\"\n");
  console.error("MOST LIKELY: an unverified sender domain. On this project as of");
  console.error("             2026-08-06 it was 550 'The updates.example.com domain is");
  console.error("             not verified' — i.e. the Sender email in Supabase → Auth →");
  console.error("             Emails → SMTP Settings was still Resend's placeholder.");
  console.error("             Set it to onboarding@resend.dev, or to an address on a");
  console.error("             domain verified at https://resend.com/domains.");
} else {
  console.error("DIAGNOSIS: unrecognised. Check Supabase → Logs → Auth for the raw");
  console.error("           'gomail: could not send email' line.");
}

process.exit(1);
