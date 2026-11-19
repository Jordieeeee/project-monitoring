/**
 * One-time account codes: what an administrator hands a person so they can set
 * a password (INVITE for a new account, RESET for a forgotten password). They
 * replace the e-mailed links, so no mail service is needed and nothing depends
 * on an inbox scanner leaving a link alone.
 *
 * Plain `.mjs` with no database or secrets, because both the application and
 * the operator scripts (`scripts/accounts.mjs`, `scripts/migrate-to-local.mjs`)
 * issue codes and must agree exactly on how they are formed and hashed.
 *
 * 20 Crockford base32 characters = 100 random bits. Codes are single-use,
 * expire, are revoked when a newer one is issued, and redemption is rate
 * limited, so guessing one is not a practical attack. Only the SHA-256 of the
 * normalised code is stored; a copy of the database cannot be used to sign in.
 */
import { createHash, randomBytes } from "node:crypto";

/** Crockford base32: no I, L, O or U, so a code read aloud or copied by hand survives. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const ACCOUNT_CODE_LENGTH = 20;

/** Hours a code stays valid. An invitation waits longer than a reset. */
export const ACCOUNT_CODE_LIFETIME_HOURS = Object.freeze({ INVITE: 72, RESET: 24 });

/** A fresh code, formatted for reading: `ABCD-EFGH-JKMN-PQRS-TVWX`. */
export function generateAccountCode() {
  // 256 is a multiple of 32, so the low five bits of a random byte are uniform.
  const characters = Array.from(randomBytes(ACCOUNT_CODE_LENGTH), (byte) => ALPHABET[byte & 31]);
  return characters.join("").match(/.{4}/g).join("-");
}

/**
 * The canonical form of whatever a person typed or pasted, or null if it
 * cannot be a code. Case, spaces and dashes are ignored, and the letters
 * Crockford reserves for misreadings map to the digits they resemble.
 */
export function normaliseAccountCode(input) {
  const compact = String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (compact.length !== ACCOUNT_CODE_LENGTH) return null;
  for (const character of compact) if (!ALPHABET.includes(character)) return null;
  return compact;
}

/** What is stored and looked up: SHA-256 of the canonical form, as hex. */
export function hashAccountCode(normalised) {
  return createHash("sha256").update(normalised).digest("hex");
}

/** When a code issued at `now` for this purpose stops working. */
export function accountCodeExpiry(purpose, now = new Date()) {
  const hours = ACCOUNT_CODE_LIFETIME_HOURS[purpose];
  if (!hours) throw new Error("Unknown account code purpose.");
  return new Date(now.getTime() + hours * 3600 * 1000);
}

/** The page a code is redeemed on. Invitations activate; resets replace a password. */
export function accountCodePath(purpose) {
  return purpose === "INVITE" ? "/set-password" : "/reset-password";
}

/**
 * A link the administrator can pass on. Built from NEXT_PUBLIC_SITE_URL, never
 * from a request's Host header, which a caller controls. Null when the site
 * address is not configured; the code alone still works.
 */
export function accountCodeLink(purpose, code, siteUrl = process.env.NEXT_PUBLIC_SITE_URL) {
  const base = String(siteUrl ?? "").trim().replace(/\/$/, "");
  if (!/^https?:\/\//.test(base)) return null;
  return `${base}${accountCodePath(purpose)}?code=${encodeURIComponent(code)}`;
}
