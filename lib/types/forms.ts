/**
 * The contract between every server action and the client form that calls it.
 * No database, no secrets, no authorization — safe to import from either side.
 */

export type ActionState = {
	ok: boolean;
  message?: string;
	/** Error that belongs above the form rather than next to a field. */
	formError?: string;
	/** Keyed by form field name. */
	fieldErrors?: Record<string, string[]>;
};

export const EMPTY_ACTION_STATE: ActionState = { ok: false };
