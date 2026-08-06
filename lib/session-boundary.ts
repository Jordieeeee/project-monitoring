/**
 * Why the proxy ended a session that was, as far as Supabase was concerned,
 * perfectly valid.
 *
 * Pure and client-safe — no database, no Supabase, no secrets. It lives in its
 * own module for exactly the reason `ACCESS_COOKIE_NAME` does: the proxy and
 * the sign-in screen have to agree on a string, and a second literal in one of
 * them is how a redirect silently stops explaining itself.
 *
 * 🔴 IT MUST STAY PURE. `lib/supabase/proxy.ts` imports Prisma, so a client
 * component importing the parameter name FROM the proxy would drag the database
 * client into the browser bundle. That is not a hypothetical — it is what the
 * first version of `app/login/_components/session-notice.tsx` did.
 */

/** Query parameter `/login` reads to explain itself. */
export const SESSION_ENDED_PARAM = "session";

/**
 * `unknown-account` — the session belongs to an `auth.users` record with no
 *   profile row here. The orphan a failed provisioning dual-write leaves.
 * `inactive-account` — there is a profile row, but its status is not `ACTIVE`:
 *   deactivated, or invited and not yet activated.
 */
export type SessionEndedReason = "unknown-account" | "inactive-account";

/**
 * What the person is told. Neither message names a role, an administrator or an
 * address, and neither says "deactivated" as an accusation — "withdrawn" covers
 * a deactivation, an unactivated invite and an administrative pause alike, and
 * the reader's next action is identical for all three.
 *
 * 🟢 NOT AN ENUMERATION LEAK, unlike everything else on the sign-in screen.
 * These are shown only to someone who arrived holding a valid session for the
 * account being described, so they have already authenticated. The sign-in
 * FAILURE message remains one sentence for all four of its causes.
 */
export const SESSION_ENDED_MESSAGES: Record<SessionEndedReason, string> = {
	"unknown-account":
		"You have been signed out. This sign-in is not linked to an account in the monitoring system. Ask a Tanauan Water District administrator to check your account before trying again.",
	"inactive-account":
		"You have been signed out. Access for this account has been withdrawn or has not been activated yet. Contact a Tanauan Water District administrator.",
};

export function sessionEndedMessage(reason: string | null): string | null {
	if (!reason) return null;
	return (
		SESSION_ENDED_MESSAGES[reason as SessionEndedReason] ?? null
	);
}
