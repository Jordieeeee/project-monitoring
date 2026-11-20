/**
 * Usernames (2026-11-19). Pure and client-safe: the dialog uses these rules as
 * UX and the server as the decision. The database repeats both rules (a CHECK
 * on the shape and a unique index on `lower(username)`), so a script cannot
 * bypass them either.
 */

export const USERNAME_MIN = 2;
export const USERNAME_MAX = 32;
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,31}$/;

export const USERNAME_RULE =
	"2–32 characters: lowercase letters, numbers, dots, dashes or underscores, starting with a letter or number.";

export function normaliseUsername(value: string): string {
	return value.trim().toLowerCase();
}

export function usernameProblem(value: string): string | null {
	const username = normaliseUsername(value);
	if (!username) return "Enter a username.";
	if (!USERNAME_PATTERN.test(username)) return `Use ${USERNAME_RULE.charAt(0).toLowerCase()}${USERNAME_RULE.slice(1)}`;
	return null;
}

/**
 * The username a REMOVED account is parked on, so its old one can be reused.
 * An account with records is never erased — its row stays so past work keeps
 * its author — but it cannot sign in either, so there is no reason for it to
 * keep holding a name somebody current wants. Derived from the id rather than
 * the old name: unique without a lookup, valid under USERNAME_PATTERN, and
 * plainly not a person's sign-in name. The old name is kept in the audit row.
 */
export function releasedUsername(userId: string): string {
	return `removed-${userId.toLowerCase().replace(/[^a-z0-9]/g, "")}`.slice(0, USERNAME_MAX);
}

/** A starting suggestion from a full name: "Maria Dela Cruz" → "mdelacruz". */
export function suggestUsername(fullName: string): string {
	const words = fullName
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, "")
		.split(/\s+/)
		.filter(Boolean);
	if (!words.length) return "";
	const candidate = words.length === 1 ? words[0] : `${words[0][0]}${words.slice(1).join("")}`;
	return candidate.slice(0, USERNAME_MAX);
}
