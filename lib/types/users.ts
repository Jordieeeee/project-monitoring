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
 * `already_invited`  — a profile row is already PENDING_ACTIVATION. Issue a
 *                      new setup code from the list.
 * `already_active`   — the person has an account and uses it. Nothing to do.
 * `deactivated`      — the account exists but was withdrawn. Reactivate it,
 *                      which keeps their history attached rather than starting
 *                      a second identity for the same person.
 */
export type InviteConflictKind =
	| "already_invited"
	| "already_active"
	| "deactivated";

export type InviteConflict = {
	kind: InviteConflictKind;
	email: string;
	userId?: string;
	name?: string;
	/** ISO string. Serialisable across the action boundary; `Date` is not. */
	invitedAt?: string;
};

/**
 * A one-time setup or reset code, returned exactly once to the administrator
 * who issued it. Only its hash is stored, so this response is the only time
 * anybody can see it. Dates are ISO strings because this crosses to a client
 * component.
 */
export type IssuedCode = {
	purpose: "INVITE" | "RESET";
	code: string;
	/** A ready-made link to the redeeming screen, or null without NEXT_PUBLIC_SITE_URL. */
	link: string | null;
	expiresAt: string;
	name: string;
	email: string;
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
	/** The code to hand over, present only on the response that issued it. */
	issuedCode?: IssuedCode;
};

export const EMPTY_USER_ACTION_STATE: UserActionState = { ok: false };
