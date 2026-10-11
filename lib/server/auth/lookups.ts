import "server-only";
import { isInternalPersonnel } from "@/lib/internal-access";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { prisma } from "@/lib/prisma";

/**
 * Server helpers behind password recovery. Never imported from `app/`.
 *
 * Three jobs, each of which exists because of something measured about this
 * deployment rather than something assumed:
 *
 *   1. Resolve an email to the `users` row an audit entry can be attributed
 *      to — which is NOT a lookup on `users.email`. See below.
 *   2. Throttle requests per client, so the "rate limited" screen can never
 *      become an oracle for which addresses exist.
 *   3. Hold every request open for the same minimum time.
 */

/* =============================================================================
   1. WHO IS THIS EMAIL
   ========================================================================== */

/**
 * 🔴 THE APP'S `users.email` IS NOT THE ADDRESS PEOPLE SIGN IN WITH.
 *
 * Verified against the live database on 2026-08-06. The ids in `public.users`
 * and `auth.users` match on all three accounts; the addresses do not, on any
 * of them:
 *
 *     public.users.email      auth.users.email
 *     admin@twd.test          admin@tanauanwd.gov.ph
 *     gm@twd.test             gm@tanauanwd.gov.ph
 *     submitter@slw.test      admin@southlw.gov.ph
 *
 * `getCurrentUser()` never noticed, because it joins on the id. This flow
 * would have: Supabase sends recovery mail to the address in `auth.users`, so
 * looking the requester up in `public.users` by the address they typed would
 * find nothing for every real account — the mail would go out and NO AUDIT ROW
 * WOULD BE WRITTEN, silently, for exactly the people who matter.
 *
 * So the chain is auth.users.email → id → public.users.id, which is correct
 * under drift and stays correct once the drift is repaired. Prisma has no
 * model for `auth.users` (it is outside the managed schema and must stay that
 * way — it is not ours to migrate), so this one read is raw SQL. Prisma
 * connects as `postgres` and can see it.
 *
 * 🟡 THE DRIFT ITSELF IS A PRE-EXISTING BUG AND IS DEPARTED FROM, NOT FIXED.
 * It is outside this change's scope and repairing it means deciding which
 * address is authoritative — a question for TWD, not for this pass. Reported
 * in the summary; `lib/constants.ts` and the seeding notes in CLAUDE.md §4
 * both still claim the `.test` addresses.
 */
export async function findAccountForRecovery(
	email: string,
): Promise<{ userId: string; orgId: string } | null> {
	const normalised = normaliseEmail(email);
	if (normalised === "") return null;

	// `citext` is not installed, and GoTrue stores addresses lowercased, so the
	// comparison is an explicit lower() on both sides rather than a guess.
	const rows = await prisma.$queryRaw<Array<{ id: string }>>`
		SELECT id::text AS id
		FROM auth.users
		WHERE lower(email) = ${normalised}
		LIMIT 1
	`;

	const authId = rows[0]?.id;
	if (!authId) return null;

	const appUser = await prisma.user.findUnique({
		where: { id: authId },
		select: { id: true, orgId: true, status: true, role: true, org: { select: { type: true } } },
	});

	// An auth account with no `users` row, or one that is not ACTIVE, is not an
	// account this system recognises. Nothing is written and — critically —
	// nothing different is SHOWN: the caller's success panel is identical
	// either way.
	//
	// PENDING_ACTIVATION is included in that exclusion on purpose. Someone who
	// has been invited but has not set a password has an invite link sitting in
	// their inbox already; the route back in is that link or a fresh invite from
	// an administrator, not a password reset for a password that does not exist.
	if (!appUser || appUser.status !== "ACTIVE" || !isInternalPersonnel(appUser)) return null;

	return { userId: appUser.id, orgId: appUser.orgId };
}

export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

/* =============================================================================
   2. THROTTLE
   ========================================================================== */

/**
 * 🔴 WHY THIS EXISTS AT ALL, WHEN SUPABASE ALREADY RATE-LIMITS.
 *
 * Supabase applies its own hourly cap on outbound auth mail — but it applies
 * it at the SEND path, and there is no send for an address that has no
 * account. So surfacing Supabase's rate-limit error directly would leak
 * exactly what this whole flow is built not to leak: "rate limited" would mean
 * the address exists, and "sent" would mean it does not, for anyone patient
 * enough to exhaust the project's quota first.
 *
 * So the "Too many requests" screen is driven ONLY by the counter below, which
 * is keyed on the CALLER and counts every attempt identically, whatever was
 * typed. Supabase's own rate-limit response is folded into the ordinary
 * success panel by the action. The two are never confused.
 *
 * 🟡 IN-MEMORY, AND HONEST ABOUT IT. This is a per-instance sliding window. On
 * Vercel it is per lambda, so a caller spread across cold starts gets more
 * than `MAX_REQUESTS_PER_WINDOW`. That is acceptable because it is not the
 * real defence — Supabase's server-side cap is, and it is unaffected by which
 * instance served the request. What this buys is a rate-limit signal that is
 * computed before the account is looked up and therefore cannot leak.
 */
const MAX_REQUESTS_PER_WINDOW = 5;
const WINDOW_MS = 15 * 60 * 1000;

const attempts = new Map<string, number[]>();

export function throttleKeyFor(ip: string | null): string {
	// A missing forwarded-for is one shared bucket rather than an exemption.
	return ip ?? "unknown";
}

/** Records an attempt. Returns true when the caller is over the limit. */
export function isThrottled(key: string, now = Date.now()): boolean {
	const cutoff = now - WINDOW_MS;
	const recent = (attempts.get(key) ?? []).filter((at) => at > cutoff);
	recent.push(now);
	attempts.set(key, recent);

	// Opportunistic sweep so an unbounded key space cannot grow forever.
	if (attempts.size > 5000) {
		for (const [otherKey, times] of attempts) {
			if (times.every((at) => at <= cutoff)) attempts.delete(otherKey);
		}
	}

	return recent.length > MAX_REQUESTS_PER_WINDOW;
}

/** Test seam: the window is module state, and suites must not inherit it. */
export function resetThrottle(): void {
	attempts.clear();
}

/* =============================================================================
   3. CONSTANT-ISH TIMING
   ========================================================================== */

/**
 * The floor every request is held to.
 *
 * An existing account costs a raw SQL read, a Prisma read, a GoTrue call and
 * an audit insert; a non-existent one costs the raw read and stops. Left
 * alone, that difference is measurable from outside and is as good an oracle
 * as an error message. Holding both to a floor above the slow path's normal
 * cost erases it.
 *
 * 🟡 A FLOOR IS NOT CONSTANT TIME, and this comment is where that is admitted.
 * If GoTrue is slow enough to overrun 1200ms the difference reappears for that
 * request. `resetPasswordForEmail` returns once the mail is QUEUED rather than
 * delivered, so the variance is bounded in practice, but a determined attacker
 * with enough samples could still see through it. Closing that properly means
 * queueing the send and returning immediately, which is a larger change than
 * this flow warrants and would cost the ability to report send failures at all.
 */
export const REQUEST_TIME_FLOOR_MS = 1200;

/**
 * The floor in force, which is the constant above unless overridden.
 *
 * `PASSWORD_RESET_TIME_FLOOR_MS` exists ONLY so the hermetic test suite does
 * not spend 1.2 seconds per call proving things that have nothing to do with
 * timing — thirty assertions about audit rows and cookies would otherwise take
 * forty seconds. The equalisation property itself is still tested against a
 * real, enforced floor; only its size changes.
 *
 * 🔴 DO NOT SET THIS IN ANY DEPLOYED ENVIRONMENT. Lowering it re-opens the
 * timing oracle that the whole of `requestPasswordReset` is arranged around.
 */
export function requestTimeFloorMs(): number {
	const override = Number(process.env.PASSWORD_RESET_TIME_FLOOR_MS);
	return Number.isFinite(override) && override > 0
		? override
		: REQUEST_TIME_FLOOR_MS;
}

export async function holdUntilFloor(
	startedAt: number,
	floorMs = requestTimeFloorMs(),
): Promise<void> {
	const remaining = floorMs - (Date.now() - startedAt);
	if (remaining > 0) {
		await new Promise((resolve) => setTimeout(resolve, remaining));
	}
}

/* =============================================================================
   THE MAILER CLIENT
   ========================================================================== */

/**
 * 🔴 A DELIBERATELY SESSION-LESS CLIENT, NOT THE ONE IN `lib/supabase/server.ts`.
 *
 * `@supabase/ssr` hard-codes `flowType: "pkce"` for both of its clients
 * (verified: `node_modules/@supabase/ssr/dist/main/createServerClient.js:33`).
 * Under PKCE, `resetPasswordForEmail` generates a code verifier and writes it
 * into that client's cookie storage — meaning into the RESPONSE, meaning into
 * the browser that asked for the link. `exchangeCodeForSession` then requires
 * that verifier back, and throws `AuthPKCECodeVerifierMissingError` without it
 * (`auth-js/GoTrueClient.js:1614`).
 *
 * Which would make this flow work only when the link is opened in the same
 * browser that requested it — and the whole premise of emailed recovery is
 * that it is not. The GM requests it at his desk and opens it on his phone.
 *
 * The flow therefore does not use PKCE at all: the emailed link carries a
 * `token_hash` and is redeemed with `verifyOtp`, which is stateless with
 * respect to the browser (`GoTrueClient.js:2030` — it POSTs to `/verify` and
 * reads no local storage). This client exists so that the request half writes
 * no verifier and no cookie either: plain `@supabase/supabase-js`, already a
 * dependency, with persistence off.
 *
 * It uses the PUBLISHABLE key, not the secret one. Asking for a reset link is
 * an anonymous operation and needs no privilege; the secret key stays reserved
 * for Storage, per CLAUDE.md §5.
 */
export function createMailerClient() {
	return createSupabaseClient(
		process.env.NEXT_PUBLIC_SUPABASE_URL!,
		process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
		{
			auth: {
				persistSession: false,
				autoRefreshToken: false,
				detectSessionInUrl: false,
			},
		},
	);
}

/**
 * Where the emailed link should land.
 *
 * 🔴 THIS MUST BE AN ABSOLUTE URL ON AN ALLOWLISTED ORIGIN. Supabase silently
 * falls back to the project's Site URL when `redirectTo` is not in the
 * dashboard's redirect allowlist, so a link that works on localhost can land
 * on the wrong host in production without any error being raised. The
 * configuration this expects is written up in CLAUDE.md §4.
 *
 * `NEXT_PUBLIC_SITE_URL` is read rather than derived from request headers on
 * purpose: `Host` is attacker-controlled, and using it here would let someone
 * point a District officer's reset link at their own domain.
 */
export function recoveryRedirectUrl(): string {
	const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
	if (base === "") {
		throw new Error(
			"NEXT_PUBLIC_SITE_URL is not set. Password recovery cannot build the link destination, and deriving it from the request Host header would let an attacker redirect someone else's reset link.",
		);
	}
	return `${base}/reset-password`;
}
