import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
	allRulesMet,
	canSubmitNewPassword,
	checkPassword,
	classifyRecoveryFailure,
	confirmFieldError,
	deadLinkDetail,
	INITIAL_REQUEST_STATE,
	initialResetState,
	isPublicPath,
	isConfinedPath,
	MIN_PASSWORD_LENGTH,
	PASSWORD_RULES,
	RESET_COPY,
	requestIsBusy,
	requestReducer,
	requestShowsForm,
	resetIsBusy,
	resetReducer,
	resetShowsContinuePanel,
	resetShowsDeadLink,
	resetShowsPasswordForm,
	submitBlockedReason,
	type RequestEvent,
	type RequestState,
	type ResetEvent,
	type ResetState,
} from "@/lib/password-reset";

/**
 * The recovery flow's rules and both of its state machines.
 *
 * Every screen in this feature is a thin renderer over the reducers here, so
 * this file is where the guarantees actually live. That is a deliberate shape:
 * this project has no jsdom and no testing-library (`vitest.config.mts` sets
 * `environment: "node"` and only collects `.test.ts`), and the brief says not
 * to introduce a new runner. Rather than assert on markup that cannot be
 * rendered, the components were written so that the things worth asserting are
 * pure functions — which is a better test anyway: "the token cannot be spent
 * without a press" is a property of the transition table, not of a `<div>`.
 *
 * The one thing a state machine genuinely cannot prove is that the COMPONENT
 * does not call the exchange from an effect. That is covered by a structural
 * assertion at the bottom, over the source itself.
 */

/**
 * A source file with its comments stripped.
 *
 * The structural guards below assert that certain calls do not APPEAR in a
 * file — and both files discuss those exact calls at length in their doc
 * comments, explaining why they are absent. Matching raw text would fail on
 * the prose that documents the rule, which is the opposite of useful.
 */
function codeOf(relativePath: string): string {
	return readFileSync(
		fileURLToPath(new URL(relativePath, import.meta.url)),
		"utf8",
	)
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/* =============================================================================
   🔴 ENUMERATION — the invariant the whole request screen exists to hold
   ========================================================================== */

describe("enumeration resistance", () => {
	it("has exactly one success sentence, with no branch on the address", () => {
		// The copy is a single frozen constant, asserted verbatim. If a future
		// edit wanted to say something different for an unknown address it would
		// have to add a second string, which is the change this is watching for.
		expect(RESET_COPY.requestSuccess).toBe(
			"If that address matches an account issued by Tanauan Water District, a reset link has been sent. The link expires in 60 minutes.",
		);
	});

	it("says nothing about whether an address is registered", () => {
		const everyUserFacingString = Object.values(RESET_COPY).join(" ").toLowerCase();

		for (const leak of [
			"no account",
			"not found",
			"does not exist",
			"unknown address",
			"no such",
			"unregistered",
			"is registered",
		]) {
			expect(everyUserFacingString).not.toContain(leak);
		}
	});

	it("phrases the success line conditionally, never as a statement of fact", () => {
		// "If that address matches…" is doing real work: an unconditional "We
		// have sent you an email" would be a lie for an unknown address and a
		// confirmation for a known one — which is the leak, stated politely.
		expect(RESET_COPY.requestSuccess.startsWith("If that address matches")).toBe(
			true,
		);
	});
});

/* =============================================================================
   🔴 ZERO AUTH CALLS ON MOUNT
   ========================================================================== */

describe("the emailed link is not redeemed on arrival", () => {
	it("lands in awaiting_confirmation, not exchanging", () => {
		expect(initialResetState({ flow: "recovery", tokenHash: "abc123", type: "recovery" })).toEqual({
			status: "awaiting_confirmation",
		});
	});

	it("computes that state without any I/O", () => {
		// The signature is the proof: it takes the URL parameters and returns a
		// value. There is nothing to await and no client to call. A scanner
		// GETting the page runs exactly this and spends nothing.
		expect(initialResetState({ flow: "recovery", tokenHash: "abc" })).not.toBeInstanceOf(Promise);
	});

	it("reaches `exchanging` ONLY through an explicit confirm", () => {
		const start: ResetState = { status: "awaiting_confirmation" };

		const everyOtherEvent: ResetEvent[] = [
			{ type: "exchanged" },
			{ type: "expired" },
			{ type: "already_used" },
			{ type: "failed", message: "boom" },
			{ type: "submit" },
			{ type: "updated" },
			{ type: "retry" },
		];

		for (const event of everyOtherEvent) {
			expect(resetReducer(start, event)).toEqual(start);
		}

		expect(resetReducer(start, { type: "confirm" })).toEqual({
			status: "exchanging",
		});
	});

	it("cannot spend the token twice from a double-click", () => {
		// The second press arrives while the first is still in flight. There is
		// no transition out of `exchanging` on `confirm`, so it is a no-op —
		// which matters because the token is single-use server-side and a second
		// exchange would destroy the session the first one legitimately created.
		const exchanging = resetReducer(
			{ status: "awaiting_confirmation" },
			{ type: "confirm" },
		);
		expect(resetReducer(exchanging, { type: "confirm" })).toEqual(exchanging);
	});

	it("treats a missing or non-recovery token as a dead link", () => {
		expect(initialResetState({ flow: "recovery", tokenHash: null }).status).toBe("expired");
		expect(initialResetState({ flow: "recovery", tokenHash: "" }).status).toBe("expired");
		expect(initialResetState({ flow: "recovery", tokenHash: "   " }).status).toBe("expired");
		expect(
			initialResetState({ flow: "recovery", tokenHash: "abc", type: "magiclink" }).status,
		).toBe("expired");
	});

	it("maps a Supabase-side rejection onto the same dead-link screen", () => {
		expect(
			initialResetState({ flow: "recovery", tokenHash: "abc", errorCode: "otp_expired" }).status,
		).toBe("expired");
		expect(
			initialResetState({ flow: "recovery", tokenHash: null, error: "access_denied" }).status,
		).toBe("expired");
	});

	/**
	 * 🔴 THE STRUCTURAL GUARD.
	 *
	 * The reducer proves the token cannot be spent without a `confirm` event.
	 * It cannot prove the COMPONENT does not dispatch one on mount — which is
	 * precisely the regression that would reintroduce the Safe Links bug, and
	 * it is a one-line change that would look reasonable in review. So the
	 * source is asserted directly. If this ever fails, read the long comment at
	 * the top of `password-link-flow.tsx` before "fixing" it.
	 *
	 * ONE component now serves BOTH `/reset-password` and `/set-password`, so
	 * this single assertion covers the invite flow too — where it matters more
	 * than here: a burnt recovery link can be re-requested by its owner, while
	 * a burnt invite locks a newly-appointed officer out with no self-service
	 * way back in at all.
	 */
	it("the password-link screen contains no effect at all", () => {
		const source = codeOf("../../components/password-link-flow.tsx");

		expect(source).not.toMatch(/useEffect/);
		expect(source).not.toMatch(/useLayoutEffect/);

		// The exchange is bound to an onClick and nowhere else. Matching the
		// binding rather than one exact spelling, so wrapping it in a ternary
		// (which the recoverable-error path does) stays legal while calling it
		// from anywhere that is not a click handler does not.
		expect(source).toMatch(/onClick=\{[\s\S]{0,160}?handleContinue/);
		// And it is never invoked at module or render level.
		expect(source).not.toMatch(/^\s*handleContinue\(\)/m);
	});

	it.each([
		["../../app/reset-password/page.tsx"],
		["../../app/set-password/page.tsx"],
	])("the page that receives the link performs no auth call (%s)", (path) => {
		const source = codeOf(path);

		expect(source).not.toMatch(
			/getUser|getClaims|verifyOtp|exchangeCodeForSession/,
		);
	});
});

/* =============================================================================
   THE REQUEST MACHINE — every state in the table
   ========================================================================== */

describe("/forgot-password states", () => {
	it("starts idle, showing the form and not busy", () => {
		expect(INITIAL_REQUEST_STATE).toEqual({ status: "idle" });
		expect(requestShowsForm(INITIAL_REQUEST_STATE)).toBe(true);
		expect(requestIsBusy(INITIAL_REQUEST_STATE)).toBe(false);
	});

	it("submitting shows the form, disabled", () => {
		const state = requestReducer(INITIAL_REQUEST_STATE, { type: "submit" });
		expect(state).toEqual({ status: "submitting" });
		expect(requestShowsForm(state)).toBe(true);
		expect(requestIsBusy(state)).toBe(true);
	});

	it.each([
		["sent", "submitted"],
		["rate_limited", "rate_limited"],
		["network_error", "network_error"],
	] as const)("submitting --%s--> %s", (event, expected) => {
		const submitting = requestReducer(INITIAL_REQUEST_STATE, { type: "submit" });
		expect(requestReducer(submitting, { type: event }).status).toBe(expected);
	});

	it("🔴 submitted REPLACES the form and is terminal", () => {
		const submitted = requestReducer(
			{ status: "submitting" },
			{ type: "sent" },
		);

		expect(requestShowsForm(submitted)).toBe(false);

		// Nothing gets back out. This is what stops the success panel being a
		// send button someone can lean on — the form mails a government
		// officer's inbox and must not be re-triggerable from the confirmation.
		const everyEvent: RequestEvent[] = [
			{ type: "submit" },
			{ type: "sent" },
			{ type: "rate_limited" },
			{ type: "network_error" },
			{ type: "retry" },
		];
		for (const event of everyEvent) {
			expect(requestReducer(submitted, event)).toEqual(submitted);
		}
	});

	it("rate-limited and network failures are recoverable, and only by retry", () => {
		for (const status of ["rate_limited", "network_error"] as const) {
			const state: RequestState = { status };
			expect(requestShowsForm(state)).toBe(true);
			expect(requestIsBusy(state)).toBe(false);
			expect(requestReducer(state, { type: "retry" })).toEqual({
				status: "idle",
			});
			// It cannot jump straight to success without going through submit.
			expect(requestReducer(state, { type: "sent" })).toEqual(state);
		}
	});

	it("cannot submit twice from one form", () => {
		const submitting = requestReducer(INITIAL_REQUEST_STATE, { type: "submit" });
		expect(requestReducer(submitting, { type: "submit" })).toEqual(submitting);
	});
});

/* =============================================================================
   THE RESET MACHINE — every state in the table
   ========================================================================== */

describe("/reset-password states", () => {
	/** Every state, with the panel it is REQUIRED to render. */
	const ALL: Array<[ResetState, "continue" | "form" | "dead" | "success"]> = [
		[{ status: "awaiting_confirmation" }, "continue"],
		[{ status: "exchanging" }, "continue"],
		[{ status: "ready" }, "form"],
		[{ status: "submitting" }, "form"],
		[{ status: "expired" }, "dead"],
		[{ status: "already_used" }, "dead"],
		// 🔴 THE TWO ERRORS ARE DIFFERENT SCREENS. Failing during the exchange
		// leaves no session, so the reader needs Continue again; failing during
		// the update leaves the session and the typed passwords intact, so the
		// form must stay. An earlier version of this union carried only a
		// message, both cases resolved to the form, and a network blip during
		// the exchange put an unusable password form on screen.
		[{ status: "error", message: "net", retry: "confirm" }, "continue"],
		[{ status: "error", message: "too short", retry: "submit" }, "form"],
		[{ status: "success" }, "success"],
	];

	it("every state renders exactly one panel, and the RIGHT one", () => {
		for (const [state, expected] of ALL) {
			const rendered = {
				continue: resetShowsContinuePanel(state),
				form: resetShowsPasswordForm(state),
				dead: resetShowsDeadLink(state),
				success: state.status === "success",
			};

			const count = Object.values(rendered).filter(Boolean).length;
			expect(count, `${state.status} rendered ${count} panels`).toBe(1);
			expect(
				rendered[expected],
				`${state.status} should render the ${expected} panel`,
			).toBe(true);
		}
	});

	it("a failed exchange returns to Continue, a failed update stays on the form", () => {
		const exchangeFailure = resetReducer(
			{ status: "exchanging" },
			{ type: "failed", message: "net" },
		);
		expect(exchangeFailure).toEqual({
			status: "error",
			message: "net",
			retry: "confirm",
		});
		// Retrying goes back to the unspent link, not to a form with no session.
		expect(resetReducer(exchangeFailure, { type: "retry" })).toEqual({
			status: "awaiting_confirmation",
		});

		const updateFailure = resetReducer(
			{ status: "submitting" },
			{ type: "failed", message: "too short" },
		);
		expect(updateFailure).toEqual({
			status: "error",
			message: "too short",
			retry: "submit",
		});
		expect(resetReducer(updateFailure, { type: "retry" })).toEqual({
			status: "ready",
		});
	});

	it("the pre-exchange panel covers arrival and the round trip", () => {
		expect(resetShowsContinuePanel({ status: "awaiting_confirmation" })).toBe(true);
		expect(resetShowsContinuePanel({ status: "exchanging" })).toBe(true);
		expect(resetIsBusy({ status: "exchanging" })).toBe(true);
	});

	it("the password form covers ready, submitting and a recoverable error", () => {
		expect(resetShowsPasswordForm({ status: "ready" })).toBe(true);
		expect(resetShowsPasswordForm({ status: "submitting" })).toBe(true);
		// 🔴 An error still shows the FORM, with the typed values intact. The
		// user is told what went wrong without being robbed of their input.
		expect(
			resetShowsPasswordForm({ status: "error", message: "x", retry: "submit" }),
		).toBe(true);
	});

	it("exchanging resolves to each of its four outcomes", () => {
		const from: ResetState = { status: "exchanging" };
		expect(resetReducer(from, { type: "exchanged" }).status).toBe("ready");
		expect(resetReducer(from, { type: "expired" }).status).toBe("expired");
		expect(resetReducer(from, { type: "already_used" }).status).toBe("already_used");
		expect(resetReducer(from, { type: "failed", message: "net" })).toEqual({
			status: "error",
			message: "net",
			retry: "confirm",
		});
	});

	it("🔴 a password cannot be submitted before there is a session", () => {
		/*
		  `submit` is accepted from exactly the two states that HAVE a session
		  behind them — `ready`, and an update failure the user is correcting —
		  and from nothing else. In particular NOT from `error` with
		  `retry: "confirm"`, which is an exchange that never completed: the
		  screen there shows the Continue panel, and a submit would be posting a
		  password with no session to post it against.
		*/
		for (const [state] of ALL) {
			const maySubmit =
				state.status === "ready" ||
				(state.status === "error" && state.retry === "submit");

			const next = resetReducer(state, { type: "submit" });
			if (maySubmit) {
				expect(next.status, `${state.status} should submit`).toBe("submitting");
			} else {
				expect(next, `${state.status} must not submit`).toEqual(state);
			}
		}
	});

	it("a corrected password is re-submittable from where the failure landed", () => {
		// The form is still on screen with the typed values in it, so the very
		// next thing the user does is fix the password and press again. Accepting
		// `submit` only from `ready` made that press a no-op — a visible, filled,
		// dead form.
		const rejected: ResetState = {
			status: "error",
			message: "too short",
			retry: "submit",
		};
		expect(resetReducer(rejected, { type: "submit" }).status).toBe("submitting");

		// And the exchange can be re-attempted straight from its own failure.
		const exchangeFailed: ResetState = {
			status: "error",
			message: "net",
			retry: "confirm",
		};
		expect(resetReducer(exchangeFailed, { type: "confirm" }).status).toBe(
			"exchanging",
		);
		// But not cross-wired: an exchange failure cannot submit a password, and
		// an update failure cannot re-run the exchange.
		expect(resetReducer(exchangeFailed, { type: "submit" })).toEqual(
			exchangeFailed,
		);
		expect(resetReducer(rejected, { type: "confirm" })).toEqual(rejected);
	});

	it("submitting resolves to success, a dead link, or back to the form", () => {
		const from: ResetState = { status: "submitting" };
		expect(resetReducer(from, { type: "updated" }).status).toBe("success");
		expect(resetReducer(from, { type: "expired" }).status).toBe("expired");
		expect(resetReducer(from, { type: "already_used" }).status).toBe("already_used");

		// 🔴 A rejected password does NOT end the flow. It lands in `error`,
		// which still renders the form — the session is fine and the fields keep
		// what was typed.
		const rejected = resetReducer(from, { type: "failed", message: "too short" });
		expect(rejected).toEqual({
			status: "error",
			message: "too short",
			retry: "submit",
		});
		expect(resetShowsPasswordForm(rejected)).toBe(true);
	});

	it("an error is recoverable back to the step it fell out of", () => {
		expect(
			resetReducer(
				{ status: "error", message: "x", retry: "submit" },
				{ type: "retry" },
			).status,
		).toBe("ready");
		expect(
			resetReducer(
				{ status: "error", message: "x", retry: "confirm" },
				{ type: "retry" },
			).status,
		).toBe("awaiting_confirmation");
	});

	it.each(["expired", "already_used", "success"] as const)(
		"%s is terminal — a spent link has no path back to a form",
		(status) => {
			const state = { status } as ResetState;
			const everyEvent: ResetEvent[] = [
				{ type: "confirm" },
				{ type: "exchanged" },
				{ type: "expired" },
				{ type: "already_used" },
				{ type: "failed", message: "x" },
				{ type: "submit" },
				{ type: "updated" },
				{ type: "retry" },
			];
			for (const event of everyEvent) {
				expect(resetReducer(state, event)).toEqual(state);
			}
		},
	);

	it("tells expired and already-used apart in the detail, not the heading", () => {
		expect(deadLinkDetail({ status: "expired" }, "recovery")).toContain("60 minutes");
		expect(deadLinkDetail({ status: "already_used" }, "recovery")).toContain("already been used");
		expect(deadLinkDetail({ status: "ready" }, "recovery")).toBeNull();
	});

	it("never shows raw auth text to the reader", () => {
		// Anything unrecognised collapses to `expired`, which is the state that
		// offers the action that actually recovers.
		expect(classifyRecoveryFailure("pgrst_something_odd").status).toBe("expired");
		expect(classifyRecoveryFailure("otp_expired").status).toBe("expired");
		expect(classifyRecoveryFailure("Token has already been used").status).toBe(
			"already_used",
		);
		expect(classifyRecoveryFailure("Failed to fetch").status).toBe("error");
	});
});

/* =============================================================================
   PASSWORD RULES AND THE SUBMIT GATE
   ========================================================================== */

describe("password requirements", () => {
	const EMAIL = "gm@tanauanwd.gov.ph";

	it("reports every rule with a verdict, in a stable order", () => {
		const results = checkPassword("", EMAIL);
		expect(results).toHaveLength(PASSWORD_RULES.length);
		expect(results.map((rule) => rule.id)).toEqual([
			"length",
			"letter",
			"number",
			"not-email",
		]);
		expect(results.every((rule) => rule.met)).toBe(false);
	});

	it("accepts a password that satisfies all of them", () => {
		expect(allRulesMet("kawayan-tanauan-7", EMAIL)).toBe(true);
	});

	it.each([
		["short1abcde", "length"],
		["123456789012345", "letter"],
		["abcdefghijklmno", "number"],
	])("%s fails the %s rule", (password, ruleId) => {
		const failed = checkPassword(password, EMAIL)
			.filter((rule) => !rule.met)
			.map((rule) => rule.id);
		expect(failed).toContain(ruleId);
	});

	it("rejects the account's own address, and its local part", () => {
		expect(allRulesMet(EMAIL, EMAIL)).toBe(false);
		expect(allRulesMet("submitter1234", "submitter@slw.test")).toBe(false);
		// A short local part is not a useful exclusion and must not ban half the
		// dictionary: "gm" appears in plenty of good passwords.
		expect(allRulesMet("gm-kawayan-2026", "gm@twd.test")).toBe(true);
	});

	it("requires at least the stated length", () => {
		expect(allRulesMet("a1".repeat(MIN_PASSWORD_LENGTH / 2 - 1), EMAIL)).toBe(false);
		expect(allRulesMet("a1".repeat(MIN_PASSWORD_LENGTH / 2), EMAIL)).toBe(true);
	});
});

describe("the submit gate", () => {
	const EMAIL = "gm@tanauanwd.gov.ph";
	const GOOD = "kawayan-tanauan-7";

	it("🔴 stays disabled while the rules are unmet", () => {
		expect(canSubmitNewPassword("short", "short", EMAIL)).toBe(false);
		expect(submitBlockedReason("short", "short", EMAIL)).toBeTruthy();
	});

	it("🔴 stays disabled while the fields do not match", () => {
		expect(canSubmitNewPassword(GOOD, `${GOOD}x`, EMAIL)).toBe(false);
		expect(submitBlockedReason(GOOD, `${GOOD}x`, EMAIL)).toBe(
			"The two passwords do not match.",
		);
	});

	it("enables only when the rules pass AND the fields match", () => {
		expect(canSubmitNewPassword(GOOD, GOOD, EMAIL)).toBe(true);
		expect(submitBlockedReason(GOOD, GOOD, EMAIL)).toBeNull();
	});

	it("🔴 the disabled state always says why", () => {
		// Every blocked combination produces a sentence naming the obstacle —
		// a greyed-out button with no explanation is how a form dead-ends.
		for (const [password, confirm] of [
			["", ""],
			["short", ""],
			["short", "short"],
			[GOOD, ""],
			[GOOD, "mismatch"],
		]) {
			const reason = submitBlockedReason(password, confirm, EMAIL);
			expect(reason).toBeTruthy();
			expect(reason!.endsWith(".")).toBe(true);
		}
	});

	it("names the single outstanding rule when only one is left", () => {
		// "abcdefghijklmno" is long enough and has a letter; it lacks a number.
		expect(submitBlockedReason("abcdefghijklmno", "", EMAIL)).toContain(
			"contains a number",
		);
	});

	it("🔴 confirm reports a mismatch on blur, not per keystroke", () => {
		// Mid-typing: touched is false, so the field is silent even though the
		// values differ. This is what stops the field reading as "wrong" for the
		// entire time it is being filled.
		expect(confirmFieldError(GOOD, "kaw", false)).toBeNull();
		// Left the field with a mismatch: now it speaks.
		expect(confirmFieldError(GOOD, "kaw", true)).toBe(
			"The two passwords do not match.",
		);
		// Empty is not a mismatch, it is unfinished.
		expect(confirmFieldError(GOOD, "", true)).toBeNull();
		expect(confirmFieldError(GOOD, GOOD, true)).toBeNull();
	});
});

/* =============================================================================
   ROUTING — what the proxy is asked to allow and contain
   ========================================================================== */

describe("route classification", () => {
	it("treats all three recovery screens as public", () => {
		// /reset-password must be reachable with NO session (the link arrives
		// that way) and /reset-password/done must be reachable after a global
		// sign-out has revoked every token on the account.
		for (const path of [
			"/login",
			"/auth/callback",
			"/forgot-password",
			"/reset-password",
			"/reset-password/done",
		]) {
			expect(isPublicPath(path), path).toBe(true);
		}
	});

	it("keeps the record private", () => {
		for (const path of ["/dashboard", "/projects", "/reports", "/review", "/"]) {
			expect(isPublicPath(path), path).toBe(false);
		}
	});

	it("🔴 contains a recovery session to /reset-password and nothing else", () => {
		expect(isConfinedPath("/reset-password", "recovery")).toBe(true);
		expect(isConfinedPath("/reset-password/done", "recovery")).toBe(true);

		// Everything a half-finished reset must be bounced off — including
		// /login, because sending someone mid-reset to a sign-in form with
		// credentials that are about to stop working is how people get stuck.
		for (const path of [
			"/dashboard",
			"/projects",
			"/reports",
			"/review",
			"/users",
			"/login",
			"/",
		]) {
			expect(isConfinedPath(path, "recovery"), path).toBe(false);
		}
	});

	it("🔴 contains an invite session to /set-password and nothing else", () => {
		expect(isConfinedPath("/set-password", "invite")).toBe(true);
		expect(isConfinedPath("/set-password/done", "invite")).toBe(true);

		for (const path of ["/dashboard", "/users", "/login", "/"]) {
			expect(isConfinedPath(path, "invite"), path).toBe(false);
		}
	});

	/**
	 * 🔴 THE TWO RESTRICTED SESSION TYPES ARE NOT INTERCHANGEABLE.
	 *
	 * The shipped recovery work asked only "is there a containment cookie",
	 * which was correct while there was exactly one kind. With two, a presence
	 * check would let a recovery session reach /set-password — where completing
	 * the form runs the ACTIVATION path — and an invite session reach
	 * /reset-password, where completing it sets a password and leaves the
	 * account PENDING_ACTIVATION forever. This is the assertion that the
	 * confinement is keyed on the type.
	 */
	it("🔴 does not let one flow reach the other flow's screen", () => {
		expect(isConfinedPath("/set-password", "recovery")).toBe(false);
		expect(isConfinedPath("/set-password/done", "recovery")).toBe(false);
		expect(isConfinedPath("/reset-password", "invite")).toBe(false);
		expect(isConfinedPath("/reset-password/done", "invite")).toBe(false);
	});

	it("does not let a lookalike prefix through", () => {
		expect(isConfinedPath("/reset-password-evil", "recovery")).toBe(false);
		expect(isConfinedPath("/set-password-evil", "invite")).toBe(false);
		expect(isPublicPath("/loginfoo")).toBe(false);
		expect(isPublicPath("/set-passwordfoo")).toBe(false);
	});
});
