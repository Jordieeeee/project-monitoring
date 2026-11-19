/**
 * The contract between the sign-in server actions and the screens that call
 * them. No database, no secrets, no authorization — safe from either side.
 */

/**
 * 🔴 ONE FAILURE FOR EVERY CREDENTIAL PROBLEM. Wrong password, unknown address,
 * deactivated or not-yet-activated account all return `invalid`, so the
 * sign-in form cannot be used to find out which addresses have accounts.
 * Only answers that say nothing about the account get their own value.
 */
export type SignInResult =
	| { ok: true; mustChangePassword?: boolean }
	| { ok: false; reason: "invalid" | "rate_limited" | "unavailable" };

/** Looking a one-time code up without consuming it. */
export type AccountCodeCheckResult =
	| { outcome: "ready"; name: string; email: string }
	| { outcome: "invalid" }
	| { outcome: "rate_limited" };

export type PasswordUpdateResult =
	| { outcome: "updated" }
	/** The code no longer works; the screen goes back to the code field. */
	| { outcome: "invalid" }
	| { outcome: "failed"; message: string };
