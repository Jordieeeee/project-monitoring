/**
 * Setting a password with a one-time code: the copy, the rules and the state
 * machine. Serves BOTH screens that do this: activating a new account
 * (`/set-password`, an INVITE code) and replacing a forgotten password
 * (`/reset-password`, a RESET code).
 *
 * Pure and client-safe: no database, no secrets. Both screens are thin
 * renderers over `codeFlowReducer`, which is what makes their behaviour
 * testable without a browser (this project has no jsdom).
 *
 * ── WHAT CHANGED WHEN SIGN-IN MOVED ONTO THE OFFICE SERVER ─────────────────
 * Passwords used to be set from e-mailed links, which needed a mail service, a
 * restricted session, a containment cookie and a "press Continue" airlock so a
 * mail scanner could not spend the single-use token. Codes need none of that:
 *  - An administrator issues the code in the app and hands it over in person or
 *    by a direct message, so no mail service is involved.
 *  - Nothing is spent by opening a page. Checking a code reads it; only
 *    submitting a new password consumes it, in the same transaction that sets
 *    the password. There is no half-finished state to contain.
 */

/* =============================================================================
   THE TWO FLOWS
   ========================================================================== */

/**
 * `invite`   — a new account being claimed by the person it was issued to.
 * `recovery` — an existing account whose holder has forgotten the password.
 */
export type PasswordFlow = "recovery" | "invite";

export function isPasswordFlow(value: unknown): value is PasswordFlow {
	return value === "recovery" || value === "invite";
}

/** The database purpose of a flow's codes. A code only works on its own screen. */
export const FLOW_PURPOSE = { invite: "INVITE", recovery: "RESET" } as const;

export const FLOW_DETAIL: Record<
	PasswordFlow,
	{
		/** The screen this flow lives on. */
		path: string;
		heading: string;
		codeIntro: string;
		formHeading: string;
		submitLabel: string;
		/** The sentence under the form, about what setting a password does. */
		sessionNote: string;
		doneHeading: string;
		doneBody: string;
	}
> = {
	recovery: {
		path: "/reset-password",
		heading: "Reset your password",
		codeIntro:
			"Enter the reset code an administrator or the General Manager gave you. It works once and expires after 24 hours.",
		formHeading: "Choose a new password",
		submitLabel: "Update password",
		sessionNote:
			"Setting a new password signs this account out on every device. You will sign in again with the new password.",
		doneHeading: "Password updated",
		doneBody:
			"Your password has been updated and every device that was signed in to this account has been signed out.",
	},
	invite: {
		path: "/set-password",
		heading: "Set your password",
		codeIntro:
			"Enter the setup code you were given with your new account. It works once and expires after 72 hours.",
		formHeading: "Choose your password",
		submitLabel: "Set password and activate",
		sessionNote:
			"Once your password is set you will be asked to sign in with it. Nobody at Tanauan Water District can see it, and no administrator can set it for you.",
		doneHeading: "Your account is ready",
		doneBody:
			"Your password has been set and your account is active. Sign in with your email address and the password you just chose.",
	},
};

/* =============================================================================
   COPY
   ========================================================================== */

export const RESET_COPY = {
	loginLink: "Forgot password?",

	forgotHeading: "Forgot your password?",
	forgotBody:
		"Ask an administrator or the General Manager. They can give you a temporary password from User accounts, and you choose your own the next time you sign in. If you were given a reset code instead, use it below.",
	forgotSafety:
		"Nobody at Tanauan Water District will ask for your password. A reset code is only ever given to you directly, never sent by an unknown sender.",
	haveCode: "I have a reset code",

	/**
	 * 🔴 ONE SENTENCE FOR EVERY REJECTED CODE: unknown, expired, already used,
	 * replaced by a newer one, or issued for the other screen. They all have the
	 * same remedy, and telling them apart would help nobody but someone guessing.
	 */
	invalidCode:
		"That code is not valid. It may be mistyped, expired, already used, or replaced by a newer code. Check it, or ask an administrator for a new one.",
	rateLimited: "Too many attempts. Wait a few minutes before trying again.",
	doneAction: "Return to sign in",
} as const;

/**
 * The one network-failure sentence. It says nothing about the code or the
 * account, so it is safe to show wherever a request did not reach the server.
 */
export const NETWORK_ERROR_MESSAGE =
	"Could not reach the server. Check the connection to the office network and try again.";

/* =============================================================================
   PUBLIC SCREENS
   ========================================================================== */

/**
 * Routes reachable without a session. `/reset-password/done` and
 * `/set-password/done` are covered by prefix, deliberately: completing either
 * flow signs the account out everywhere, so the confirmation has no session to
 * render with.
 */
export const PUBLIC_PATH_PREFIXES = [
	"/login",
	"/forgot-password",
	"/reset-password",
	"/set-password",
] as const;

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PATH_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
	);
}

/* =============================================================================
   PASSWORD RULES
   ========================================================================== */

/**
 * NIST SP 800-63B is explicit that length is what matters and that composition
 * rules ("must contain a symbol") push people toward `Password1!` rather than
 * toward anything stronger. So the list below is short and led by length. The
 * brief asks for an explicit checklist rather than a strength meter, which is
 * the right call for the same reason: a percentage bar claims a measurement
 * nobody is making, whereas a rule either passes or it does not.
 */
export const MIN_PASSWORD_LENGTH = 12;

export type PasswordRule = {
	id: string;
	/** Short enough to read at 375px without wrapping to three lines. */
	label: string;
	test: (password: string, email: string) => boolean;
};

export const PASSWORD_RULES: readonly PasswordRule[] = [
	{
		id: "length",
		label: `At least ${MIN_PASSWORD_LENGTH} characters`,
		test: (password) => password.length >= MIN_PASSWORD_LENGTH,
	},
	{
		id: "letter",
		label: "Contains a letter",
		test: (password) => /\p{L}/u.test(password),
	},
	{
		id: "number",
		label: "Contains a number",
		test: (password) => /\p{Nd}/u.test(password),
	},
	{
		/**
		 * The one exclusion worth keeping. An address is the single most
		 * guessable string an attacker already holds for this account, and
		 * people reach for it when told "make it memorable".
		 */
		id: "not-email",
		label: "Is not your email address",
		test: (password, email) => {
			const trimmed = password.trim().toLowerCase();
			const account = email.trim().toLowerCase();
			if (trimmed === "") return false;
			if (account === "") return true;
			const local = account.split("@")[0] ?? "";
			if (trimmed === account) return false;
			// A four-character local part is too short to be a meaningful
			// exclusion — "gm" would ban every password containing "gm".
			return !(local.length >= 5 && trimmed.includes(local));
		},
	},
] as const;

export type RuleResult = { id: string; label: string; met: boolean };

/** Every rule with its current verdict, in declaration order. */
export function checkPassword(password: string, email = ""): RuleResult[] {
	return PASSWORD_RULES.map((rule) => ({
		id: rule.id,
		label: rule.label,
		met: rule.test(password, email),
	}));
}

export function allRulesMet(password: string, email = ""): boolean {
	return PASSWORD_RULES.every((rule) => rule.test(password, email));
}

/**
 * Why the submit button is disabled, or `null` when it is not.
 *
 * `confirm` is passed separately from `confirmTouched` because the mismatch
 * message must not appear while the field is still being typed — confirm
 * validates on blur, not per keystroke — but the BUTTON must still be disabled
 * from the first keystroke, or the form would accept a submit it is going to
 * reject.
 */
export function submitBlockedReason(
	password: string,
	confirm: string,
	email = "",
): string | null {
	if (password === "") return "Enter a new password.";
	if (!allRulesMet(password, email)) {
		const unmet = checkPassword(password, email).filter((rule) => !rule.met);
		return unmet.length === 1
			? `The new password still needs: ${unmet[0].label.toLowerCase()}.`
			: `The new password does not yet meet ${unmet.length} of the requirements below.`;
	}
	if (confirm === "") return "Confirm the new password.";
	if (confirm !== password) return "The two passwords do not match.";
	return null;
}

export function canSubmitNewPassword(
	password: string,
	confirm: string,
	email = "",
): boolean {
	return submitBlockedReason(password, confirm, email) === null;
}

/**
 * The confirm field's own error, shown only once the field has been left.
 * Separate from `submitBlockedReason` because they answer different questions:
 * this one is field-level and blur-gated, that one governs the button.
 */
export function confirmFieldError(
	password: string,
	confirm: string,
	touched: boolean,
): string | null {
	if (!touched || confirm === "") return null;
	return confirm === password ? null : "The two passwords do not match.";
}

/** The server's own wording when a submitted password breaks the rules. */
export const PASSWORD_RULES_SENTENCE = `It needs at least ${MIN_PASSWORD_LENGTH} characters, including a letter and a number, and must not be your email address.`;

/* =============================================================================
   THE CODE FLOW
   ========================================================================== */

/**
 * `entering`   — the code field, with a message when a previous code was refused.
 * `checking`   — the code is being looked up (read only; nothing is consumed).
 * `ready`      — the code is valid; the password form shows whose account it is.
 * `submitting` — the new password is being set, consuming the code.
 * `error`      — the server refused the password; the form stays as typed.
 * `success`    — done; the screen moves to its confirmation route.
 */
export type CodeFlowState =
	| { status: "entering"; message?: string }
	| { status: "checking" }
	| { status: "ready"; account: CodeAccount }
	| { status: "submitting"; account: CodeAccount }
	| { status: "error"; account: CodeAccount; message: string }
	| { status: "success" };

export type CodeAccount = { name: string; email: string };

export type CodeFlowEvent =
	| { type: "check" }
	| { type: "checked"; account: CodeAccount }
	/** The code was refused, before or at submission. Back to the code field. */
	| { type: "rejected"; message: string }
	| { type: "submit" }
	| { type: "updated" }
	/** The password was refused or the request failed; the code is still unspent. */
	| { type: "failed"; message: string }
	/** "Use a different code". */
	| { type: "change_code" };

export const INITIAL_CODE_FLOW_STATE: CodeFlowState = { status: "entering" };

/**
 * 🔴 THE TRANSITION TABLE IS THE GUARANTEE.
 *  - `check` is accepted only from `entering`, so a double click looks the
 *    code up once.
 *  - `submit` is accepted only with a checked account on screen (`ready`, or
 *    `error` after a refused password, where the typed values are still in the
 *    fields and the next press must work).
 *  - `success` accepts nothing: the code is spent and the screen moves on.
 */
export function codeFlowReducer(state: CodeFlowState, event: CodeFlowEvent): CodeFlowState {
	switch (state.status) {
		case "entering":
			return event.type === "check" ? { status: "checking" } : state;

		case "checking":
			if (event.type === "checked") return { status: "ready", account: event.account };
			if (event.type === "rejected") return { status: "entering", message: event.message };
			return state;

		case "ready":
		case "error":
			if (event.type === "submit") return { status: "submitting", account: state.account };
			if (event.type === "change_code") return { status: "entering" };
			return state;

		case "submitting":
			switch (event.type) {
				case "updated":
					return { status: "success" };
				case "failed":
					return { status: "error", account: state.account, message: event.message };
				case "rejected":
					// The code stopped working between checking and submitting
					// (expired, or replaced by a newer one).
					return { status: "entering", message: event.message };
				default:
					return state;
			}

		case "success":
			return state;
	}
}

export function codeFlowShowsPasswordForm(
	state: CodeFlowState,
): state is Extract<CodeFlowState, { account: CodeAccount }> {
	return state.status === "ready" || state.status === "submitting" || state.status === "error";
}

export function codeFlowIsBusy(state: CodeFlowState): boolean {
	return state.status === "checking" || state.status === "submitting";
}
