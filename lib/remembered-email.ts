/**
 * "Remember me" on the sign-in screen.
 *
 * 🔴 WHAT IS REMEMBERED IS THE ADDRESS, AND ONLY THE ADDRESS. Never the
 * password, never a token, never a session. The checkbox saves the person
 * re-typing `admin@tanauanwd.gov.ph` every morning; it does not keep them
 * signed in, and it cannot — session lifetime belongs to Supabase and is not
 * something a checkbox in this app may extend.
 *
 * 🟡 IT IS OPT-IN FOR A REASON. A District office workstation is shared, and
 * a remembered address tells the next person who used this machine. That is a
 * disclosure, so it happens only when someone ticks the box, and unticking it
 * erases the stored value immediately rather than at the next sign-in.
 *
 * Storage is per-origin and per-browser, like the theme choice, and every
 * access is wrapped: a private window or a browser set to block site data
 * throws on `localStorage`, and the sign-in form must not break because of it.
 */
export const REMEMBERED_EMAIL_KEY = "twd-remembered-email";

/** The stored address, or "" when there is none or storage is unavailable. */
export function readRememberedEmail(): string {
	try {
		return localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? "";
	} catch {
		return "";
	}
}

/**
 * Remember an address. An empty or blank one clears instead of storing, so a
 * ticked box with nothing typed cannot leave a useless entry behind.
 */
export function writeRememberedEmail(email: string): void {
	const trimmed = email.trim();
	try {
		if (trimmed === "") localStorage.removeItem(REMEMBERED_EMAIL_KEY);
		else localStorage.setItem(REMEMBERED_EMAIL_KEY, trimmed);
	} catch {
		// Storage denied. The address simply will not survive the reload.
	}
}

export function clearRememberedEmail(): void {
	try {
		localStorage.removeItem(REMEMBERED_EMAIL_KEY);
	} catch {
		// Nothing to do — there was nothing we could have written either.
	}
}
