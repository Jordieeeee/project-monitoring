/**
 * Setting a password from an emailed link: the copy, the rules, and the two
 * state machines. Serves BOTH flows that do this — password recovery
 * (`/reset-password`) and account activation from an invite
 * (`/set-password`).
 *
 * Pure and client-safe — no database, no Supabase, no secrets. Both screens are
 * thin renderers over the reducers below, which is what makes the guarantees in
 * this flow testable without a browser: this project has no jsdom and no
 * testing-library (see `vitest.config.mts`, `environment: "node"`,
 * `include: **\/__tests__\/**\/*.test.ts`), and adding either to assert a
 * `<div>` would be a new dependency for something the state machine already
 * answers more directly.
 *
 * 🔴 THE MOST IMPORTANT THING IN THIS FILE is `initialResetState()`. It is a
 * PURE FUNCTION of the URL parameters and it returns `awaiting_confirmation`.
 * Nothing about arriving at either screen consumes the token — see the long
 * note on that function for the reason, which is that TWD is a government
 * district and its inbound mail is scanned.
 *
 * ── WHY ONE MODULE AND NOT TWO ────────────────────────────────────────────
 * An invite is the same machinery as a recovery with a different token type:
 * the same single-use `token_hash` in the same kind of email, redeemed with the
 * same `verifyOtp` call, producing the same restricted session, ending in the
 * same global sign-out. A second copy would be a second place for the Safe
 * Links airlock to be forgotten, a second password validator to drift from this
 * one, and a second confinement rule for the proxy to get wrong. What genuinely
 * differs between the two is WORDS and one destination path, and both of those
 * live in `PASSWORD_FLOWS` below.
 */

/* =============================================================================
   COPY
   Verbatim, in one place, so the request screen and its own test cannot drift.
   Institutional register: plain sentences, no exclamation marks, no cheer.
   ========================================================================== */

export const RESET_COPY = {
	loginLink: "Forgot password?",

	requestHeading: "Reset your password",
	requestSubhead:
		"Enter the email address on your account. If it matches an issued account, a reset link will be sent.",
	requestSubmit: "Send reset link",

	/**
	 * 🔴 ONE SENTENCE FOR BOTH OUTCOMES.
	 *
	 * This is what the user sees whether the address belongs to the District's
	 * General Manager or to nobody at all. There is deliberately no second
	 * variant of this string anywhere in the codebase: a "we couldn't find that
	 * address" message would turn this form into a directory lookup for which
	 * named government officers hold accounts, which is the first step of a
	 * targeted attack. The sign-in screen already makes the same trade for the
	 * same reason (`app/login/page.tsx`).
	 */
	requestSuccess:
		"If that address matches an account issued by Tanauan Water District, a reset link has been sent. The link expires in 60 minutes.",

	rateLimited: "Too many requests. Wait a few minutes before trying again.",

	/*
	  Shared by both flows. Everything that used to sit here and differs between
	  a reset and an invite — the headings, the two button labels, the
	  confirmation copy — moved into `FLOW_DETAIL` above, so there is one place
	  a screen reads its words from and no way for the two screens to disagree
	  about what the same button does.
	*/
	expired: "This link is no longer valid. It may have expired or already been used.",
	doneAction: "Return to sign in",
} as const;

/**
 * The one network-failure sentence, shared by both screens.
 *
 * 🔴 It says nothing about the address that was typed, because it must not.
 * A connection failure is true regardless of whether the account exists, so
 * this string is safe to show on the request screen — the same carve-out the
 * login page makes for rate limiting and connectivity, and for the same
 * reason: neither is an answer about the account.
 */
export const NETWORK_ERROR_MESSAGE =
	"Could not reach the server. Check your internet connection and try again.";

/** How long a recovery link is stated to last. Matches the copy above. */
export const LINK_LIFETIME_MINUTES = 60;

/* =============================================================================
   THE TWO FLOWS
   ========================================================================== */

/**
 * The two ways someone sets a password from a link in their inbox.
 *
 * `recovery` — an existing account whose holder has forgotten the password.
 * `invite`   — a brand new account, issued by an administrator, being claimed
 *              by the person it was issued to.
 *
 * The string values are also the Supabase OTP `type`s (`verifyOtp({ type })`)
 * and the `type=` parameter in the emailed link, deliberately: three names for
 * one concept is how a link ends up being verified as the wrong kind of token.
 */
export type PasswordFlow = "recovery" | "invite";

export const PASSWORD_FLOWS = ["recovery", "invite"] as const;

export function isPasswordFlow(value: unknown): value is PasswordFlow {
	return value === "recovery" || value === "invite";
}

/**
 * Everything that differs between the two, in one place.
 *
 * 🔴 THE `deadLinkAction` FIELD IS THE ONE THAT MATTERS AND IT IS NOT
 * SYMMETRICAL.
 *
 * A dead RECOVERY link has a self-service way out: `/forgot-password` will send
 * another. A dead INVITE does not, and it must not pretend to. Public signup is
 * disabled on this project, an account still in `PENDING_ACTIVATION` is not an
 * account `findAccountForRecovery` will act on, and so a "request a new link"
 * button on the invite screen would send a newly-appointed District officer to
 * a form that returns a reassuring success panel and sends nothing at all. The
 * only real answer is "ask the administrator who invited you", and that is what
 * the screen says.
 */
export const FLOW_DETAIL: Record<
	PasswordFlow,
	{
		/** Where the emailed link lands, and the only path this flow may reach. */
		path: string;
		heading: string;
		/** The pre-exchange airlock panel. */
		confirmHeading: string;
		confirmBody: string;
		confirmButton: string;
		formHeading: string;
		submitLabel: string;
		/** What the reader is told when the link is spent. */
		deadLinkDetailExpired: string;
		deadLinkDetailUsed: string;
		/** `null` when there is no self-service recovery from a dead link. */
		deadLinkAction: { href: string; label: string } | null;
		deadLinkAdvice: string;
		/** The sentence under the form, about what setting a password does. */
		sessionNote: string;
		doneHeading: string;
		doneBody: string;
	}
> = {
	recovery: {
		path: "/reset-password",
		heading: "Reset your password",
		confirmHeading: "Confirm it is you",
		confirmBody: "Confirm below to continue. This link can only be used once.",
		confirmButton: "Continue",
		formHeading: "Choose a new password",
		submitLabel: "Update password",
		deadLinkDetailExpired:
			"Reset links last 60 minutes and work once. Request another and use the newest one in your inbox.",
		deadLinkDetailUsed:
			"This link has already been used to set a password. If that was not you, request another link and change your password now.",
		deadLinkAction: { href: "/forgot-password", label: "Request a new link" },
		deadLinkAdvice: "",
		sessionNote:
			"Setting a new password signs this account out everywhere, including this device. You will sign in again with the new password.",
		doneHeading: "Password updated",
		doneBody:
			"Your password has been updated. You have been signed out of all other devices.",
	},
	invite: {
		path: "/set-password",
		heading: "Set your password",
		confirmHeading: "Activate your account",
		confirmBody:
			"Tanauan Water District has issued you an account. Confirm below to choose your password. This link can only be used once.",
		confirmButton: "Continue",
		formHeading: "Choose your password",
		submitLabel: "Set password and activate",
		deadLinkDetailExpired:
			"Invitation links last a limited time and work once. This one can no longer be used.",
		deadLinkDetailUsed:
			"This invitation has already been used to set a password. If that was you, sign in with it. If it was not, tell a Tanauan Water District administrator now.",
		// 🔴 No self-service action. See the note above this record.
		deadLinkAction: null,
		deadLinkAdvice:
			"Ask the Tanauan Water District administrator who invited you to send a new invitation. Accounts are issued by TWD; there is no way to create one yourself.",
		sessionNote:
			"Once your password is set you will be asked to sign in with it. Nobody at Tanauan Water District can see it, and no administrator can set it for you.",
		doneHeading: "Your account is ready",
		doneBody:
			"Your password has been set and your account is active. Sign in with your email address and the password you just chose.",
	},
};

/* =============================================================================
   THE CONTAINMENT COOKIE
   ========================================================================== */

/**
 * Set by the token exchange, cleared when the password is set.
 *
 * 🔴 THE COOKIE'S VALUE IS THE FLOW, AND THAT IS THE WHOLE POINT OF THIS
 * REVISION.
 *
 * Before invites existed there was one cookie, `twd-password-recovery`, and the
 * proxy asked only "is it present". That was correct while there was exactly
 * one kind of restricted session — but the moment a second one exists, a
 * presence check means a recovery session can reach `/set-password` and an
 * invite session can reach `/reset-password`. Neither is catastrophic on its
 * own (both sessions belong to the account they were minted for), but they are
 * different operations with different audit rows and different completion
 * effects: an invite session completing the RECOVERY action would set a
 * password and never flip the account out of `PENDING_ACTIVATION`, leaving a
 * person with a working password and an account the proxy refuses to admit.
 *
 * So the cookie carries which flow it belongs to, the proxy confines it to that
 * flow's path and no other, and each server action refuses a cookie of the
 * wrong type. The name changed with it, which invalidates any recovery cookie
 * in flight at deploy time — worth stating, and harmless: the cookie lives 20
 * minutes and the worst case is one person pressing Continue again.
 *
 * 🟡 WHAT THIS IS AND IS NOT. It is a CONTAINMENT marker, not a privilege
 * boundary. After a successful exchange the browser holds a genuine Supabase
 * session; this cookie is what tells the proxy to keep that session on its own
 * screen and off the record. It is `httpOnly` so page script cannot clear it,
 * but someone who deleted it by hand would reach the app with a real session —
 * and that is not an escalation, because completing the flow already proves
 * control of the account's inbox, which is exactly what setting a password and
 * signing in normally would prove. The value of the cookie is that a
 * half-finished reset cannot wander into the record by accident.
 */
export const ACCESS_COOKIE_NAME = "twd-account-access";

/**
 * Long enough to choose a password without being rushed, short enough that an
 * abandoned reset on a shared District desktop does not sit there all day.
 */
export const ACCESS_COOKIE_MAX_AGE_SECONDS = 20 * 60;

/** The flow a containment cookie names, or `null` if it names nothing valid. */
export function flowFromCookie(value: string | undefined | null): PasswordFlow | null {
	return isPasswordFlow(value) ? value : null;
}

/** The one path a contained session of this flow may reach. */
export function confinementPathFor(flow: PasswordFlow): string {
	return FLOW_DETAIL[flow].path;
}

/**
 * Routes reachable without a session. `/auth` is listed because the proxy
 * already exempted it before this feature existed and a callback route is
 * still planned; the password screens are the rest.
 *
 * `/reset-password` covers `/reset-password/done` by prefix, and `/set-password`
 * covers `/set-password/done` the same way. That is deliberate — a done screen
 * is reached immediately after a GLOBAL sign-out, so by the time it renders
 * there is no session left to authenticate it with.
 */
export const PUBLIC_PATH_PREFIXES = [
	"/login",
	"/auth",
	"/forgot-password",
	"/reset-password",
	"/set-password",
] as const;

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PATH_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
	);
}

/**
 * Is this path inside the screen a session contained by `flow` may use?
 *
 * 🔴 ASKED PER FLOW, NEVER "is this any restricted screen". A recovery session
 * asking about `/set-password` gets `false`, and an invite session asking about
 * `/reset-password` gets `false`. That asymmetry IS the fix described on
 * `ACCESS_COOKIE_NAME`.
 */
export function isConfinedPath(pathname: string, flow: PasswordFlow): boolean {
	const path = confinementPathFor(flow);
	return pathname === path || pathname.startsWith(`${path}/`);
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
 * The brief requires the disabled state to communicate its reason, so the
 * reason is computed here rather than inferred from a boolean at the call
 * site. `confirm` is passed separately from `confirmTouched` because the
 * mismatch message must not appear while the field is still being typed —
 * the brief asks for confirm to validate on blur, not per keystroke — but the
 * BUTTON must still be disabled from the first keystroke, or the form would
 * accept a submit it is going to reject.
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

/* =============================================================================
   /forgot-password — THE REQUEST MACHINE
   ========================================================================== */

export type RequestState =
	| { status: "idle" }
	| { status: "submitting" }
	| { status: "submitted" }
	| { status: "rate_limited" }
	| { status: "network_error" };

export type RequestEvent =
	| { type: "submit" }
	| { type: "sent" }
	| { type: "rate_limited" }
	| { type: "network_error" }
	/** Leaving a recoverable failure to try again. */
	| { type: "retry" };

export const INITIAL_REQUEST_STATE: RequestState = { status: "idle" };

/**
 * 🔴 `submitted` IS TERMINAL. There is no event out of it.
 *
 * The brief requires the form to be REPLACED by the confirmation rather than
 * left sitting under a toast, and this is where that is enforced: once the
 * machine reaches `submitted` there is no transition back to `idle`, so the
 * form cannot be re-rendered and cannot be spam-submitted from the success
 * state. Someone who genuinely needs a second link reloads the page — a
 * deliberate cost, and the only thing standing between this form and being an
 * open mail relay pointed at a District officer's inbox.
 */
export function requestReducer(
	state: RequestState,
	event: RequestEvent,
): RequestState {
	switch (state.status) {
		case "idle":
			return event.type === "submit" ? { status: "submitting" } : state;

		case "submitting":
			switch (event.type) {
				case "sent":
					return { status: "submitted" };
				case "rate_limited":
					return { status: "rate_limited" };
				case "network_error":
					return { status: "network_error" };
				default:
					return state;
			}

		case "rate_limited":
		case "network_error":
			// Both are the user's to retry; neither may skip straight to sent.
			return event.type === "retry" ? { status: "idle" } : state;

		case "submitted":
			return state;
	}
}

/** Does this state still render the email form? */
export function requestShowsForm(state: RequestState): boolean {
	return state.status !== "submitted";
}

export function requestIsBusy(state: RequestState): boolean {
	return state.status === "submitting";
}

/* =============================================================================
   /reset-password — THE RESET MACHINE
   ========================================================================== */

/**
 * The brief's union, plus the two states its own state table asks for and the
 * inline sketch omits: `already_used` (distinct from `expired` because the
 * server can tell them apart and the reader deserves the true one) and a
 * transport failure, carried here as `error` with a message so there is one
 * shape for "something went wrong that is not the link's fault".
 */
export type ResetState =
	| { status: "awaiting_confirmation" }
	| { status: "exchanging" }
	| { status: "ready" }
	| { status: "submitting" }
	| { status: "expired" }
	| { status: "already_used" }
	/**
	 * 🔴 `retry` IS NOT OPTIONAL, AND THE SCREEN IS WRONG WITHOUT IT.
	 *
	 * A transport failure can happen at two completely different moments, and
	 * they need opposite screens. Fail during the EXCHANGE and there is no
	 * session — the user must press Continue again, and showing them a password
	 * form would be offering a form that cannot possibly submit. Fail during the
	 * UPDATE and the session is fine and their typed passwords are still in the
	 * fields — the form must stay exactly as it was.
	 *
	 * The first version of this union carried only a message, so both cases
	 * rendered the password form and a network blip during the exchange put an
	 * unusable form on screen. The state now remembers which step it fell out
	 * of, which makes that unrepresentable rather than merely fixed.
	 */
	| { status: "error"; message: string; retry: "confirm" | "submit" }
	| { status: "success" };

export type ResetEvent =
	/** The user pressed Continue. THE ONLY WAY INTO `exchanging`. */
	| { type: "confirm" }
	| { type: "exchanged" }
	| { type: "expired" }
	| { type: "already_used" }
	| { type: "failed"; message: string }
	| { type: "submit" }
	| { type: "updated" }
	| { type: "retry" };

/**
 * 🔴 THE STATE A RECOVERY LINK LANDS IN, AND WHY IT IS NOT `exchanging`.
 *
 * TWD is a government water district. Its mail is almost certainly filtered by
 * Microsoft 365 Safe Links or the Google Workspace equivalent, and those
 * scanners issue a GET against every URL in an inbound message, before the
 * recipient has seen it. A Supabase recovery token is single-use. So a page
 * that exchanged the token on mount would be exchanged by the SCANNER, and the
 * General Manager clicking the link in his own inbox thirty seconds later
 * would be told, correctly and uselessly, that his brand new link had already
 * been used.
 *
 * This function is therefore pure. It reads the URL and returns a state. It
 * performs no I/O, touches no Supabase client, and is not allowed to grow one:
 * the exchange happens only in response to `{ type: "confirm" }`, which only a
 * human pressing a button can produce. A scanner following the link renders
 * HTML and burns nothing.
 *
 * A MISSING OR MALFORMED TOKEN lands in `expired` rather than in an error.
 * From the reader's side those are the same event — the link in their mail does
 * not work — and `expired` is the state that offers the action that helps,
 * which is to request another one.
 */
export function initialResetState(params: {
	tokenHash?: string | null;
	type?: string | null;
	/** Which screen this is. A link of any other type is refused. */
	flow: PasswordFlow;
	/** Supabase appends these when it rejects a link at its own endpoint. */
	error?: string | null;
	errorCode?: string | null;
}): ResetState {
	if (params.error || params.errorCode) {
		return classifyRecoveryFailure(params.errorCode ?? params.error ?? "");
	}
	if (!params.tokenHash || params.tokenHash.trim() === "") {
		return { status: "expired" };
	}
	/*
	  🔴 A LINK FOR A DIFFERENT PURPOSE IS NOT THIS SCREEN'S LINK.

	  An invite token arriving at `/reset-password`, or a recovery token at
	  `/set-password`, lands on the dead-link panel rather than being redeemed.
	  Being strict here means `verifyOtp` is never called with a type the screen
	  did not expect — which matters because the two flows have different
	  completion effects (an invite activates the account; a recovery does not),
	  and redeeming one as the other would leave the account half-provisioned.
	  The proxy enforces the same separation on the SESSION; this enforces it on
	  the TOKEN, before a session exists.
	*/
	if (params.type != null && params.type !== params.flow) {
		return { status: "expired" };
	}
	return { status: "awaiting_confirmation" };
}

/**
 * Map a Supabase auth failure onto the state the reader should see.
 *
 * Everything that means "this link is spent" collapses into `expired` or
 * `already_used`; only a genuine transport failure becomes `error`, because
 * only a transport failure is worth retrying with the same link.
 */
export function classifyRecoveryFailure(raw: string): ResetState {
	const text = raw.toLowerCase();

	if (
		text.includes("expired") ||
		text.includes("otp_expired") ||
		text.includes("invalid") ||
		text.includes("not found") ||
		text.includes("bad_jwt") ||
		text.includes("token has invalid claims")
	) {
		return { status: "expired" };
	}
	if (text.includes("already") || text.includes("used")) {
		return { status: "already_used" };
	}
	if (
		text.includes("failed to fetch") ||
		text.includes("networkerror") ||
		text.includes("network request failed") ||
		text.includes("fetch failed")
	) {
		// Reached only from the exchange half — a URL-borne error and a failed
		// `verifyOtp` both predate any session, so Continue is what to retry.
		return { status: "error", message: NETWORK_ERROR_MESSAGE, retry: "confirm" };
	}
	// Unrecognised: treat as a dead link rather than showing raw auth text to
	// a General Manager. `expired` offers the action that recovers.
	return { status: "expired" };
}

export const RESET_TERMINAL_STATUSES = [
	"expired",
	"already_used",
	"success",
] as const;

/**
 * 🔴 THE TRANSITION TABLE IS THE CONTAINMENT.
 *
 * Every guard below exists to make one impossible combination unrepresentable
 * rather than merely unrendered:
 *
 *  - `confirm` is accepted ONLY from `awaiting_confirmation`, so the token can
 *    be exchanged exactly once per page load however many times the button is
 *    pressed. That is the double-click case, and on a token that is single-use
 *    server-side the second exchange would return "already used" and destroy a
 *    session the first one had just legitimately created.
 *  - `submit` is accepted ONLY from `ready`, so a password cannot be sent
 *    before there is a session to send it with.
 *  - `expired`, `already_used` and `success` accept nothing except `retry`
 *    (and `success` not even that). A spent link has no path back to a form.
 */
export function resetReducer(state: ResetState, event: ResetEvent): ResetState {
	switch (state.status) {
		case "awaiting_confirmation":
			return event.type === "confirm" ? { status: "exchanging" } : state;

		case "exchanging":
			switch (event.type) {
				case "exchanged":
					return { status: "ready" };
				case "expired":
					return { status: "expired" };
				case "already_used":
					return { status: "already_used" };
				case "failed":
					// No session was established, so the screen must go back to
					// the Continue panel — not to a password form that could not
					// possibly submit.
					return { status: "error", message: event.message, retry: "confirm" };
				default:
					return state;
			}

		case "ready":
			return event.type === "submit" ? { status: "submitting" } : state;

		case "submitting":
			switch (event.type) {
				case "updated":
					return { status: "success" };
				case "expired":
					return { status: "expired" };
				case "already_used":
					return { status: "already_used" };
				case "failed":
					// 🔴 STILL RENDERS THE FORM. The session is good and the typed
					// passwords are still in the fields; the message goes above
					// them. Never clear the form on a validation failure.
					return { status: "error", message: event.message, retry: "submit" };
				default:
					return state;
			}

		case "error":
			// Recoverable, back to whichever step it fell out of.
			if (event.type === "retry") {
				return {
					status: state.retry === "confirm" ? "awaiting_confirmation" : "ready",
				};
			}
			/*
			  🔴 A REJECTED PASSWORD MUST BE RE-SUBMITTABLE FROM WHERE IT LANDED.
			  After a failed update the screen still shows the form with the typed
			  values in it, so the very next thing the user does is correct the
			  password and press the button again. Accepting `submit` only from
			  `ready` made that press a no-op — the form was visible, filled, and
			  dead. The guard is `retry === "submit"`, so an exchange failure
			  (which has no session behind it) still cannot submit anything.
			*/
			if (event.type === "submit" && state.retry === "submit") {
				return { status: "submitting" };
			}
			// Likewise, the exchange can be re-attempted straight from its own
			// failure without a separate retry step.
			if (event.type === "confirm" && state.retry === "confirm") {
				return { status: "exchanging" };
			}
			return state;

		case "expired":
		case "already_used":
		case "success":
			return state;
	}
}

/** Does this state render the new-password form? */
export function resetShowsPasswordForm(state: ResetState): boolean {
	return (
		state.status === "ready" ||
		state.status === "submitting" ||
		(state.status === "error" && state.retry === "submit")
	);
}

/** Does this state render the pre-exchange Continue panel? */
export function resetShowsContinuePanel(state: ResetState): boolean {
	return (
		state.status === "awaiting_confirmation" ||
		state.status === "exchanging" ||
		(state.status === "error" && state.retry === "confirm")
	);
}

/** Does this state render the dead-link panel and its "request a new link"? */
export function resetShowsDeadLink(state: ResetState): boolean {
	return state.status === "expired" || state.status === "already_used";
}

export function resetIsBusy(state: ResetState): boolean {
	return state.status === "exchanging" || state.status === "submitting";
}

/**
 * The heading and body for a dead link. `already_used` is told apart from
 * `expired` in the SUBHEAD only — the heading stays the brief's one sentence,
 * because the reader's next action is identical either way.
 */
export function deadLinkDetail(
	state: ResetState,
	flow: PasswordFlow,
): string | null {
	const detail = FLOW_DETAIL[flow];
	switch (state.status) {
		case "expired":
			return detail.deadLinkDetailExpired;
		case "already_used":
			return detail.deadLinkDetailUsed;
		default:
			return null;
	}
}
