import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
	allRulesMet,
	canSubmitNewPassword,
	checkPassword,
	codeFlowIsBusy,
	codeFlowReducer,
	codeFlowShowsPasswordForm,
	confirmFieldError,
	FLOW_DETAIL,
	FLOW_PURPOSE,
	INITIAL_CODE_FLOW_STATE,
	isPublicPath,
	MIN_PASSWORD_LENGTH,
	PASSWORD_RULES,
	RESET_COPY,
	submitBlockedReason,
	type CodeFlowEvent,
	type CodeFlowState,
} from "@/lib/password-reset";

const ACCOUNT = { name: "Maria Santos", email: "msantos@tanauanwd.gov.ph" };
const run = (events: CodeFlowEvent[], from: CodeFlowState = INITIAL_CODE_FLOW_STATE) =>
	events.reduce(codeFlowReducer, from);

/* =============================================================================
   THE CODE FLOW
   ========================================================================== */

describe("setting a password with a one-time code", () => {
	it("starts on the code field, showing no password form", () => {
		expect(INITIAL_CODE_FLOW_STATE).toEqual({ status: "entering" });
		expect(codeFlowShowsPasswordForm(INITIAL_CODE_FLOW_STATE)).toBe(false);
	});

	it("shows whose account it is once the code checks out", () => {
		const state = run([{ type: "check" }, { type: "checked", account: ACCOUNT }]);
		expect(state).toEqual({ status: "ready", account: ACCOUNT });
		expect(codeFlowShowsPasswordForm(state)).toBe(true);
	});

	it("returns to the code field with the reason when a code is refused", () => {
		const state = run([{ type: "check" }, { type: "rejected", message: RESET_COPY.invalidCode }]);
		expect(state).toEqual({ status: "entering", message: RESET_COPY.invalidCode });
	});

	it("looks a code up once however many times Continue is pressed", () => {
		const checking = run([{ type: "check" }]);
		expect(codeFlowReducer(checking, { type: "check" })).toBe(checking);
		expect(codeFlowIsBusy(checking)).toBe(true);
	});

	it("🔴 cannot submit a password before a code has been checked", () => {
		expect(run([{ type: "submit" }])).toEqual(INITIAL_CODE_FLOW_STATE);
		expect(run([{ type: "check" }, { type: "submit" }])).toEqual({ status: "checking" });
	});

	it("keeps the form, and the account, when the password is refused", () => {
		const state = run([
			{ type: "check" },
			{ type: "checked", account: ACCOUNT },
			{ type: "submit" },
			{ type: "failed", message: "That password does not meet the requirements." },
		]);
		expect(state).toEqual({ status: "error", account: ACCOUNT, message: "That password does not meet the requirements." });
		expect(codeFlowShowsPasswordForm(state)).toBe(true);
		// The corrected password can be sent straight from there.
		expect(codeFlowReducer(state, { type: "submit" })).toEqual({ status: "submitting", account: ACCOUNT });
	});

	it("goes back to the code field if the code stopped working before submission", () => {
		const state = run([
			{ type: "check" },
			{ type: "checked", account: ACCOUNT },
			{ type: "submit" },
			{ type: "rejected", message: RESET_COPY.invalidCode },
		]);
		expect(state).toEqual({ status: "entering", message: RESET_COPY.invalidCode });
	});

	it("lets the person switch to a different code", () => {
		const ready = run([{ type: "check" }, { type: "checked", account: ACCOUNT }]);
		expect(codeFlowReducer(ready, { type: "change_code" })).toEqual({ status: "entering" });
	});

	it("is finished once the password is set", () => {
		const done = run([{ type: "check" }, { type: "checked", account: ACCOUNT }, { type: "submit" }, { type: "updated" }]);
		expect(done).toEqual({ status: "success" });
		for (const event of [{ type: "check" }, { type: "submit" }, { type: "change_code" }] as CodeFlowEvent[]) {
			expect(codeFlowReducer(done, event)).toBe(done);
		}
	});

	it("🔴 the code screen does nothing on arrival", () => {
		// Opening a shared link must never act on the code: it only pre-fills
		// the field. An effect in the component is where that would creep in.
		const source = readFileSync(
			fileURLToPath(new URL("../../components/account-code-flow.tsx", import.meta.url)),
			"utf8",
		);
		expect(source).not.toMatch(/\buseEffect\b|\buseLayoutEffect\b/);
	});
});

describe("the two kinds of code", () => {
	it("bind each screen to its own purpose", () => {
		expect(FLOW_PURPOSE).toEqual({ invite: "INVITE", recovery: "RESET" });
		expect(FLOW_DETAIL.invite.path).toBe("/set-password");
		expect(FLOW_DETAIL.recovery.path).toBe("/reset-password");
	});

	it("🔴 refuse every bad code with the same sentence", () => {
		// Unknown, expired, used, replaced and wrong-screen codes share one remedy,
		// so the screen does not tell a guesser which one they hit.
		expect(RESET_COPY.invalidCode).toMatch(/expired, already used, or replaced/);
		expect(Object.values(RESET_COPY).filter((text) => /code/i.test(text) && /not valid/i.test(text))).toHaveLength(1);
	});

	it("say nothing on the forgot-password screen that depends on who is asking", () => {
		expect(RESET_COPY.forgotBody).not.toMatch(/\{|\$/);
		expect(RESET_COPY.forgotBody).toMatch(/reset code/);
	});
});

/* =============================================================================
   PASSWORD RULES (unchanged by the move to local sign-in)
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
   ROUTING — what the proxy lets through without a session
   ========================================================================== */

describe("route classification", () => {
	it("treats the sign-in and password screens as public", () => {
		// The code screens are reached with no session, and their done screens
		// after every session of the account has been ended.
		for (const path of [
			"/login",
			"/forgot-password",
			"/reset-password",
			"/reset-password/done",
			"/set-password",
			"/set-password/done",
		]) {
			expect(isPublicPath(path), path).toBe(true);
		}
	});

	it("keeps the record private", () => {
		for (const path of ["/dashboard", "/projects", "/documents", "/users", "/account", "/attachments/x", "/"]) {
			expect(isPublicPath(path), path).toBe(false);
		}
	});

	it("no longer exempts the old Supabase callback path", () => {
		expect(isPublicPath("/auth/callback")).toBe(false);
	});

	it("does not let a lookalike prefix through", () => {
		expect(isPublicPath("/loginfoo")).toBe(false);
		expect(isPublicPath("/set-passwordfoo")).toBe(false);
		expect(isPublicPath("/reset-password-evil")).toBe(false);
	});
});
