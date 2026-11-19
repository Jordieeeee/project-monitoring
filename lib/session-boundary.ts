/**
 * Why the proxy sent someone back to the sign-in screen, as a query parameter
 * and the sentence shown for it. Pure and client-safe: the sign-in screen reads
 * it, and importing it must not pull Prisma into the browser bundle (the
 * secret-containment test checks this).
 */

export const SESSION_ENDED_PARAM = "session";

export type SessionEndedReason = "expired" | "inactive-account";

export const SESSION_ENDED_MESSAGES: Record<SessionEndedReason, string> = {
	expired:
		"Your session has ended. Sign in again to continue.",
	"inactive-account":
		"You have been signed out. Access for this account has been withdrawn or has not been activated yet. Contact a Tanauan Water District administrator.",
};

export function sessionEndedMessage(reason: string | null): string | null {
	if (!reason) return null;
	return (
		SESSION_ENDED_MESSAGES[reason as SessionEndedReason] ?? null
	);
}
