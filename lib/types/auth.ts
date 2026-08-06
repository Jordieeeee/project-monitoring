/**
 * The contract between the recovery server actions and the two client screens
 * that call them. No database, no secrets, no authorization — safe from either
 * side, in the shape `lib/types/forms.ts` already established.
 *
 * Each result maps one-to-one onto an event in `lib/password-reset.ts`, which
 * is what keeps the wire format and the state machines from drifting: a new
 * outcome here has nowhere to go until a matching event exists there.
 */

/**
 * 🔴 THERE IS NO `not_found` OUTCOME, AND THERE MUST NEVER BE ONE.
 *
 * A request for an address with no account returns `sent`, exactly like one
 * for the General Manager's. The type is the enforcement: a future edit that
 * wanted to tell the caller "no such account" would have to add a variant
 * here, in a file whose whole purpose is to say that it may not.
 */
export type RecoveryRequestResult =
	| { outcome: "sent" }
	| { outcome: "rate_limited" }
	| { outcome: "network_error" };

export type RecoveryExchangeResult =
	| { outcome: "ready"; email: string }
	| { outcome: "expired" }
	| { outcome: "already_used" }
	| { outcome: "failed"; message: string };

export type PasswordUpdateResult =
	| { outcome: "updated" }
	/** The recovery session died mid-flow — the link must be requested again. */
	| { outcome: "expired" }
	| { outcome: "failed"; message: string };
