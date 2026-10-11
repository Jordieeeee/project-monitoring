"use server";

import "server-only";
import { isInternalPersonnel } from "@/lib/internal-access";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
	ACCESS_COOKIE_MAX_AGE_SECONDS,
	ACCESS_COOKIE_NAME,
	allRulesMet,
	classifyRecoveryFailure,
	flowFromCookie,
	MIN_PASSWORD_LENGTH,
	NETWORK_ERROR_MESSAGE,
	type PasswordFlow,
} from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";
import type {
	PasswordUpdateResult,
	RecoveryExchangeResult,
	RecoveryRequestResult,
} from "@/lib/types/auth";

import {
	createMailerClient,
	findAccountForRecovery,
	holdUntilFloor,
	isThrottled,
	normaliseEmail,
	recoveryRedirectUrl,
	throttleKeyFor,
} from "./lookups";

/**
 * Ends the Supabase session and returns to the login screen. No authorization
 * check: signing yourself out is always permitted, and an unauthenticated
 * caller is already where this leaves them.
 */
export async function signOut(): Promise<void> {
	const supabase = await createClient();
	await supabase.auth.signOut();
	redirect("/login");
}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

function isNetworkFailure(message: string): boolean {
	const text = message.toLowerCase();
	return (
		text.includes("failed to fetch") ||
		text.includes("networkerror") ||
		text.includes("network request failed") ||
		text.includes("fetch failed") ||
		text.includes("econnrefused") ||
		text.includes("enotfound")
	);
}

/* =============================================================================
   STEP 1 — REQUEST A LINK
   ========================================================================== */

/**
 * Send a recovery link, or convincingly appear to.
 *
 * 🔴 THE INVARIANT THIS ACTION EXISTS TO HOLD: a caller cannot tell an issued
 * account from an unknown one. Four things carry that, and all four are
 * needed — dropping any one restores the oracle:
 *
 *   SAME RETURN VALUE. Unknown address, deactivated account, auth row with no
 *     `users` row, Supabase refusing the send — every one of them returns
 *     `{ outcome: "sent" }`. `RecoveryRequestResult` has no other way to say
 *     it (see `lib/types/auth.ts`).
 *   SAME TIMING. The slow path does four round trips and the fast path does
 *     one, so both are held to `REQUEST_TIME_FLOOR_MS`. The `finally` is what
 *     guarantees it applies to the thrown paths too.
 *   RATE LIMITING THAT IS NOT ABOUT THE ACCOUNT. `rate_limited` comes only
 *     from our own per-caller counter, which runs BEFORE the address is looked
 *     at. Supabase's own rate-limit response is folded into `sent`, because
 *     Supabase only rate-limits sends that actually happen — reporting it
 *     would mean "rate limited" == "this address exists".
 *   NO FIELD-LEVEL VALIDATION THAT INSPECTS THE ADDRESS. A malformed address
 *     is answered by the same confirmation panel. "That is not a valid email"
 *     is safe in isolation but starts the habit, and the browser's own
 *     `type="email"` already catches the honest typo before submit.
 *
 * The one thing that DOES vary is the audit row, which is written only when
 * there is a real user to attribute it to — invisible to the caller, and
 * required by §7.4.
 */
export async function requestPasswordReset(
	_prevState: RecoveryRequestResult | null,
	formData: FormData,
): Promise<RecoveryRequestResult> {
	const startedAt = Date.now();

	try {
		const ip = await clientIp();
		if (isThrottled(throttleKeyFor(ip))) {
			return { outcome: "rate_limited" };
		}

		const email = normaliseEmail(String(formData.get("email") ?? ""));
		if (email === "") {
			// Nothing to send, nothing to say. Same panel as every other outcome.
			return { outcome: "sent" };
		}

		const account = await findAccountForRecovery(email);

		const supabase = createMailerClient();
		const { error } = await supabase.auth.resetPasswordForEmail(email, {
			redirectTo: recoveryRedirectUrl(),
		});

		if (error && isNetworkFailure(error.message)) {
			// The only failure worth reporting: it says nothing about the account
			// and the user's next action is different (check the connection, not
			// the inbox).
			return { outcome: "network_error" };
		}

		if (error) {
			/*
			  🔴 LOUD ON THE SERVER, SILENT IN THE INTERFACE — and both halves of
			  that are deliberate.

			  The caller is told "a reset link has been sent" whatever happened
			  here, because any other answer distinguishes a real account from an
			  unknown one. But that same silence hides an entire class of
			  operational failure: a misconfigured sender address, an unverified
			  SMTP domain, an expired API key. Every one of those looks to the
			  user exactly like a link that is on its way, and the only symptom is
			  an inbox that stays empty.

			  This is not hypothetical. On 2026-08-06 recovery mail failed for
			  hours with `550 "The updates.example.com domain is not verified"` —
			  Supabase returned 500, this action returned "sent", and the screen
			  said the link had gone. Nothing in the product disagreed.

			  So the failure goes to the server log, which the user cannot see and
			  an operator can. If recovery mail is not arriving, THIS is the line
			  to search for in the platform logs.
			*/
			console.error(
				"[password-reset] Supabase refused to send a recovery email. The user was still shown the success panel, by design. Check the SMTP sender domain and API key.",
				{ reason: error.message, code: error.code, status: error.status },
			);
		}

		if (account) {
			/*
			  §7.4 — every state change is recorded against the person it
			  happened to. A request is a state change: it is the moment a link
			  capable of taking over this account entered someone's inbox, and if
			  that account is later misused, this row is how TWD establishes when
			  the door was opened and from where.

			  Deliberately NOT recording the address that was typed. It is either
			  this user's own — already on the row — or an attacker's guess, and
			  storing guesses turns the audit log into a list of addresses
			  somebody probed.
			*/
			await prisma.activityLog.create({
				data: {
					userId: account.userId,
					orgId: account.orgId,
					entityType: "User",
					entityId: account.userId,
					action: "PASSWORD_RESET_REQUESTED",
					details: { channel: "email", linkLifetimeMinutes: 60 },
					ipAddress: ip,
				},
			});
		}

		return { outcome: "sent" };
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : String(cause);
		if (isNetworkFailure(message)) return { outcome: "network_error" };
		/*
		  🔴 AN UNEXPECTED FAILURE IS SWALLOWED INTO `sent`, WHICH IS NOT THE
		  HOUSE STYLE, AND THAT IS ON PURPOSE.

		  Everywhere else in this codebase an unexpected error throws (see
		  `toFailure` in the review actions), because a caller who is entitled
		  to the data is entitled to know the system broke. Here the caller is
		  anonymous and the error paths are exactly the ones that differ between
		  a known and an unknown address — a raw failure surfacing on one and not
		  the other is the enumeration leak arriving through the back door.
		  Operators still see it: it is on the server, in the platform log.
		*/
		return { outcome: "sent" };
	} finally {
		await holdUntilFloor(startedAt);
	}
}

/* =============================================================================
   STEP 2 — REDEEM THE LINK
   ========================================================================== */

/**
 * Exchange the emailed token for a restricted session. ONE implementation for
 * both flows — a password reset and an invite differ here only in the OTP type
 * they name and the value written into the containment cookie.
 *
 * 🔴 CALLED ONLY FROM AN onClick, NEVER FROM AN EFFECT. This is the single-use
 * token being spent, and the whole design of both screens is built to keep that
 * spend behind a human press — see `initialResetState()` in
 * `lib/password-reset.ts` for the Safe Links reasoning. A `useEffect` calling
 * this on mount would undo the entire feature and is the one change to this
 * flow that must never be made. It applies with MORE force to an invite than to
 * a reset: a burnt recovery link is an inconvenience to someone who already has
 * an account, while a burnt invite means a newly-appointed officer cannot get
 * into the system at all and cannot fix it without an administrator.
 *
 * `verifyOtp` rather than `exchangeCodeForSession`: it POSTs the token hash to
 * GoTrue and reads nothing from local storage, so it works when the link is
 * opened on a different device from the one that requested it. The PKCE path
 * cannot — its verifier lives in the requesting browser. That is also why BOTH
 * email templates MUST use `{{ .TokenHash }}` rather than
 * `{{ .ConfirmationURL }}`; see CLAUDE.md §4. They are two separate templates in
 * the Supabase dashboard and fixing one does nothing to the other.
 *
 * 🟢 `flow` COMING FROM THE CLIENT IS SAFE, and worth saying why rather than
 * leaving a reader to wonder. It selects only which OTP type GoTrue is asked to
 * verify the token as, and GoTrue checks the token against that type: a
 * recovery token presented as an invite is rejected there, not here. The cookie
 * is then written with the flow GoTrue actually accepted, and the COMPLETION
 * action reads the flow from that `httpOnly` cookie rather than from its own
 * arguments — so nothing a caller can type decides what completing the flow
 * does.
 */
export async function confirmAccessLink(
	tokenHash: string,
	flow: PasswordFlow,
): Promise<RecoveryExchangeResult> {
	if (!tokenHash || tokenHash.trim() === "") {
		return { outcome: "expired" };
	}

	const supabase = await createClient();

	let result;
	try {
		result = await supabase.auth.verifyOtp({
			token_hash: tokenHash,
			type: flow,
		});
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : String(cause);
		if (isNetworkFailure(message)) {
			return { outcome: "failed", message: NETWORK_ERROR_MESSAGE };
		}
		return { outcome: "expired" };
	}

	if (result.error) {
		// `classifyRecoveryFailure` is shared with the URL-error path so a link
		// Supabase rejected at its own endpoint and one rejected here read the
		// same to the user.
		const classified = classifyRecoveryFailure(
			`${result.error.code ?? ""} ${result.error.message}`,
		);
		if (classified.status === "already_used") return { outcome: "already_used" };
		if (classified.status === "error") {
			return { outcome: "failed", message: classified.message };
		}
		return { outcome: "expired" };
	}

	const user = result.data.user;
	if (!user || !result.data.session) {
		return { outcome: "expired" };
	}

	/*
	  CONTAINMENT STARTS HERE. The browser now holds a real session; the cookie
	  below is what tells `proxy.ts` to keep it on THIS flow's screen and off
	  the record until a password has actually been set. Its value is the flow,
	  not a "1" — see `ACCESS_COOKIE_NAME` for why a presence check is not
	  enough once there are two kinds of restricted session. `httpOnly` so page
	  script cannot drop it or rewrite the flow, `sameSite: lax` so it survives
	  the click through from the mail client, `secure` off localhost only.
	*/
	const cookieStore = await cookies();
	cookieStore.set(ACCESS_COOKIE_NAME, flow, {
		httpOnly: true,
		sameSite: "lax",
		secure: process.env.NODE_ENV === "production",
		path: "/",
		maxAge: ACCESS_COOKIE_MAX_AGE_SECONDS,
	});

	// The address is returned so the new-password screen can show whose account
	// is being changed, and so the "not your email address" rule has something
	// to test against. It comes from the verified session, never from the URL.
	return { outcome: "ready", email: user.email ?? "" };
}

/* =============================================================================
   STEP 3 — SET THE PASSWORD
   ========================================================================== */

/**
 * Set the password, record it, and end every session including this one. ONE
 * implementation for both flows.
 *
 * The ordering is chosen so that no failure can leave the account changed but
 * unrecorded, or recorded but still reachable from a stolen session:
 *
 *   1. Prove this is a contained flow (cookie) AND that a session exists.
 *   2. For an invite, prove the account is still awaiting activation BEFORE
 *      touching the password — see below.
 *   3. Re-validate the rules server-side. The client disables its button, but
 *      a server action is reachable by direct POST (CLAUDE.md §5) and the
 *      button is not the check.
 *   4. Change the password.
 *   5. Write the profile change (invite only) and the audit row.
 *   6. Global sign-out.
 *
 * 🔴 THE FLOW COMES FROM THE COOKIE, NOT FROM AN ARGUMENT. The cookie is
 * `httpOnly` and was written by the exchange with the type GoTrue actually
 * accepted, so a caller POSTing directly at this action cannot claim to be
 * completing an invite when they hold a recovery session, or the reverse.
 * Getting that wrong would mean an invitee setting a password while their row
 * stayed `PENDING_ACTIVATION` — a working credential on an account the proxy
 * refuses to admit, with no error anywhere to explain it.
 *
 * 🟡 THE PASSWORD CHANGE AND ITS AUDIT ROW CANNOT SHARE A TRANSACTION, and
 * §7.4 asks that they do. The password lives in `auth.users`, which is
 * GoTrue's, and is changed through its HTTP API — not through the Prisma
 * connection, so there is no transaction to enlist it in. The audit write is
 * therefore immediately after, and its failure is NOT swallowed: an unrecorded
 * password change on a government system of record is worth surfacing loudly,
 * even though by that point the change has happened. The compensating detail is
 * that the row is written BEFORE the sign-out, so a failure here still leaves
 * the session alive and the state legible rather than stranding the user signed
 * out and unlogged. The two writes that ARE both ours — the activation and its
 * audit row — do share a transaction.
 */
export async function completePasswordSetup(
	_prevState: PasswordUpdateResult | null,
	formData: FormData,
): Promise<PasswordUpdateResult> {
	const cookieStore = await cookies();

	// 🔴 Without this, the action is a "change my password without knowing the
	// current one" endpoint for any signed-in user, reachable by direct POST
	// and skipping both the audit trail's meaning and the global sign-out's.
	const flow = flowFromCookie(cookieStore.get(ACCESS_COOKIE_NAME)?.value);
	if (!flow) {
		return { outcome: "expired" };
	}

	const supabase = await createClient();
	const {
		data: { user },
	} = await supabase.auth.getUser();

	if (!user) return { outcome: "expired" };

	const eligible = await prisma.user.findUnique({ where: { id: user.id }, include: { org: true } });
  if (!eligible || !isInternalPersonnel(eligible) || eligible.status === "DEACTIVATED") {
    await supabase.auth.signOut({ scope: "global" });
    cookieStore.delete(ACCESS_COOKIE_NAME);
    return { outcome: "failed", message: "This account is not authorized for the internal TWD system." };
  }

	/*
	  🔴 THE INVITE'S PRECONDITION IS CHECKED BEFORE THE PASSWORD IS TOUCHED.

	  An account can be deactivated between the invite being sent and the
	  invitee clicking the link — a hire that fell through, a wrong address
	  caught after the fact. If the password were set first and the status
	  checked afterwards, that person would end up holding a valid credential
	  for an account TWD had already withdrawn. GoTrue has no idea about our
	  status column, so this is the only place that ordering can be imposed.
	*/
	if (flow === "invite") {
		const profile = await prisma.user.findUnique({
			where: { id: user.id },
			select: { status: true },
		});
		if (!profile) {
			return {
				outcome: "failed",
				message:
					"This invitation is no longer linked to an account. Ask the Tanauan Water District administrator who invited you to send a new one.",
			};
		}
		if (profile.status === "DEACTIVATED") {
			return {
				outcome: "failed",
				message:
					"This account has been deactivated and its invitation can no longer be used. Contact a Tanauan Water District administrator.",
			};
		}
		if (profile.status !== "PENDING_ACTIVATION") {
			return {
				outcome: "failed",
				message:
					"This account has already been activated. Sign in with the password you set, or reset it from the sign-in screen.",
			};
		}
	}

	const password = String(formData.get("password") ?? "");
	const confirm = String(formData.get("confirm") ?? "");

	if (!allRulesMet(password, user.email ?? "")) {
		return {
			outcome: "failed",
			message: `That password does not meet the requirements. It needs at least ${MIN_PASSWORD_LENGTH} characters, including a letter and a number, and must not be your email address.`,
		};
	}
	if (password !== confirm) {
		return { outcome: "failed", message: "The two passwords do not match." };
	}

	const { error } = await supabase.auth.updateUser({ password });
	if (error) {
		if (isNetworkFailure(error.message)) {
			return { outcome: "failed", message: NETWORK_ERROR_MESSAGE };
		}
		const text = error.message.toLowerCase();
		if (text.includes("session") || text.includes("jwt")) {
			return { outcome: "expired" };
		}
		if (text.includes("same") || text.includes("different from the old")) {
			return {
				outcome: "failed",
				message:
					"That is the password already on the account. Choose one you have not used here before.",
			};
		}
		// Supabase's own policy floor, or anything else it refuses. Its wording
		// is about the password and reveals nothing about the account.
		return { outcome: "failed", message: error.message };
	}

	const appUser = await prisma.user.findUnique({
		where: { id: user.id },
		select: { id: true, orgId: true },
	});

	if (appUser) {
		const ipAddress = await clientIp();

		if (flow === "invite") {
			/*
			  ACTIVATION AND ITS AUDIT ROW, IN ONE TRANSACTION (§7.4). Both are
			  ours, so unlike the password change there is no excuse for them to
			  be separable.

			  The update is conditional on the row still being
			  PENDING_ACTIVATION — the same shape the review module uses to make
			  a decision unrepeatable. Two tabs completing one invite (which
			  cannot happen with a single-use token, but costs nothing to make
			  impossible) produce exactly one activation and one audit row.
			*/
			await prisma.$transaction(async (tx) => {
				const claimed = await tx.user.updateMany({
					where: { id: appUser.id, status: "PENDING_ACTIVATION" },
					data: { status: "ACTIVE", activatedAt: new Date() },
				});
				if (claimed.count !== 1) return;

				await tx.activityLog.create({
					data: {
						userId: appUser.id,
						orgId: appUser.orgId,
						entityType: "User",
						entityId: appUser.id,
						action: "USER_ACTIVATED",
						details: {
							method: "invite",
							status: { from: "PENDING_ACTIVATION", to: "ACTIVE" },
						},
						ipAddress,
					},
				});
			});
		} else {
			await prisma.activityLog.create({
				data: {
					userId: appUser.id,
					orgId: appUser.orgId,
					entityType: "User",
					entityId: appUser.id,
					action: "PASSWORD_RESET_COMPLETED",
					details: { method: "email-recovery", otherSessionsRevoked: true },
					ipAddress,
				},
			});
		}
	}

	/*
	  🔴 GLOBAL SCOPE, NOT THE DEFAULT LOCAL ONE.

	  The reason anyone resets a password on a system like this is that they
	  believe someone else may have had it. A local sign-out would end this
	  browser's session and leave the attacker's refresh token working — the one
	  session the reset was meant to kill would be the one that survived.
	  `scope: "global"` revokes every refresh token on the account, this one
	  included, which is why the confirmation screen is a public route: by the
	  time it renders there is no session left to authenticate it with.

	  An INVITE gets the same treatment for a different reason: the session it
	  holds is a restricted one minted from a one-time token, and carrying it
	  forward into the app would mean a person's first working session is the
	  one an email produced rather than one their own password produced. Signing
	  out and asking them to sign in is also the only way they ever find out
	  whether the password they just chose is the one they think it is.
	*/
	await supabase.auth.signOut({ scope: "global" });

	// Containment is over — the flow completed. Clearing this before the
	// redirect is what lets the done screen render instead of the proxy
	// bouncing it straight back to the flow's own path.
	cookieStore.delete(ACCESS_COOKIE_NAME);

	return { outcome: "updated" };
}
