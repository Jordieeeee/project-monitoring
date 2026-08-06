/**
 * The contract between the provisioning server actions and the client screens
 * that call them. No database, no secrets, no authorization — safe from either
 * side, in the shape `lib/types/forms.ts` established.
 */

/**
 * A recoverable collision between an invitation and something that already
 * exists. Each variant has a DIFFERENT next step, which is the entire reason
 * they are told apart instead of collapsing into one "could not invite".
 *
 * `already_invited`  — a profile row is already PENDING_ACTIVATION. Resend.
 * `already_active`   — the person has an account and uses it. Nothing to do.
 * `deactivated`      — the account exists but was withdrawn. Reactivate it,
 *                      which keeps their history attached rather than starting
 *                      a second identity for the same person.
 * `auth_orphan`      — Supabase already holds this address but this system has
 *                      no profile row for it. Neither inviting nor reactivating
 *                      will work; it needs a human to look at the auth user.
 */
export type InviteConflictKind =
	| "already_invited"
	| "already_active"
	| "deactivated"
	| "auth_orphan";

export type InviteConflict = {
	kind: InviteConflictKind;
	email: string;
	/** Absent for `auth_orphan` — there is no profile row to point at. */
	userId?: string;
	name?: string;
	/** ISO string. Serialisable across the action boundary; `Date` is not. */
	invitedAt?: string;
};

export type UserActionState = {
	ok: boolean;
	/** Error that belongs above the form rather than next to a field. */
	formError?: string;
	/** Keyed by form field name. */
	fieldErrors?: Record<string, string[]>;
	/** A collision the screen can offer a specific next step for. */
	conflict?: InviteConflict;
	/** Shown on success. Names what happened to whom. */
	message?: string;
};

export const EMPTY_USER_ACTION_STATE: UserActionState = { ok: false };
