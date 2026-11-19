"use server";

import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { currentSession } from "@/lib/auth";
import { isInternalPersonnel } from "@/lib/internal-access";
import {
	allRulesMet,
	FLOW_PURPOSE,
	isPasswordFlow,
	PASSWORD_RULES_SENTENCE,
	RESET_COPY,
} from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import type { ActionState } from "@/lib/types/forms";
import type {
	AccountCodeCheckResult,
	PasswordUpdateResult,
	SignInResult,
} from "@/lib/types/auth";

import { findLiveAccountCode } from "./account-codes";
import {
	accountCodeAttemptsByIp,
	clientContext,
	holdUntilFloor,
	normaliseEmail,
	passwordChangeFailuresByUser,
	SIGN_IN_TIME_FLOOR_MS,
	signInAttemptsByIp,
	signInFailuresByEmail,
	throttleKeyFor,
} from "./lookups";
import { hashPassword, MAX_PASSWORD_LENGTH, verifyPassword } from "./password";
import {
	createSession,
	deleteSessionByToken,
	deleteUserSessions,
	SESSION_COOKIE,
	sessionCookieOptions,
} from "./session";

/* =============================================================================
   SIGN IN / SIGN OUT
   ========================================================================== */

/**
 * Checks an address and password and, if they belong to an active TWD Admin or
 * GM, starts a session.
 *
 * 🔴 EVERY CREDENTIAL FAILURE LOOKS THE SAME: same result, same work (the
 * password hash is computed even for an unknown address), and a time floor
 * covering the audit write that only real accounts get. Otherwise the form
 * would answer "does gm@tanauanwd.gov.ph have an account?" for anyone on the
 * office network.
 */
export async function signIn(
	_prevState: SignInResult | null,
	formData: FormData,
): Promise<SignInResult> {
	const startedAt = Date.now();
	try {
		const { ipAddress, userAgent } = await clientContext();
		// One field accepts either the address or the username (2026-11-19). An
		// "@" can only appear in an address, so the two never overlap.
		const email = normaliseEmail(String(formData.get("email") ?? ""));
		const password = String(formData.get("password") ?? "");

		if (signInAttemptsByIp.hit(throttleKeyFor(ipAddress)) || signInFailuresByEmail.blocked(email)) {
			return { ok: false, reason: "rate_limited" };
		}

		const select = { id: true, orgId: true, status: true, role: true, passwordHash: true, mustChangePassword: true, org: { select: { type: true } } } as const;
		const user = !email
			? null
			: email.includes("@")
				? await prisma.user.findUnique({ where: { email }, select })
				: await prisma.user.findFirst({ where: { username: { equals: email, mode: "insensitive" } }, select });
		const passwordMatches = await verifyPassword(password, user?.passwordHash);

		if (!user || !passwordMatches || user.status !== "ACTIVE" || !isInternalPersonnel(user)) {
			signInFailuresByEmail.hit(email);
			if (user) {
				// Recorded against the account so repeated failures are visible in
				// its history. The typed address is never stored for unknown ones.
				await prisma.activityLog
					.create({
						data: {
							userId: user.id,
							orgId: user.orgId,
							entityType: "User",
							entityId: user.id,
							action: "USER_SIGN_IN_FAILED",
							ipAddress,
						},
					})
					.catch((error) => console.error("[auth] could not record a failed sign-in", error));
			}
			return { ok: false, reason: "invalid" };
		}

		signInFailuresByEmail.clear(email);
		const now = new Date();
		const session = await prisma.$transaction(async (tx) => {
			const created = await createSession(tx, user.id, { ipAddress, userAgent }, now);
			await tx.user.update({ where: { id: user.id }, data: { lastLogin: now } });
			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "User",
					entityId: user.id,
					action: "USER_SIGNED_IN",
					ipAddress,
				},
			});
			return created;
		});

		(await cookies()).set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
		return { ok: true, mustChangePassword: user.mustChangePassword };
	} catch (error) {
		console.error("[auth] sign-in failed unexpectedly", error);
		return { ok: false, reason: "unavailable" };
	} finally {
		await holdUntilFloor(startedAt, SIGN_IN_TIME_FLOOR_MS);
	}
}

/**
 * Ends this browser's session and returns to the sign-in screen. No
 * authorization check: signing yourself out is always permitted.
 */
export async function signOut(): Promise<void> {
	const cookieStore = await cookies();
	await deleteSessionByToken(cookieStore.get(SESSION_COOKIE)?.value).catch((error) =>
		console.error("[auth] could not delete the session row on sign-out", error),
	);
	cookieStore.delete(SESSION_COOKIE);
	redirect("/login");
}

/* =============================================================================
   ONE-TIME CODES
   ========================================================================== */

/** Who may redeem a code of each purpose: an invitation activates, a reset needs an active account. */
function eligible(
	purpose: "INVITE" | "RESET",
	user: { status: string; role: string; org: { type: string } },
): boolean {
	if (!isInternalPersonnel(user)) return false;
	return purpose === "INVITE" ? user.status === "PENDING_ACTIVATION" : user.status === "ACTIVE";
}

/**
 * Looks a code up so the screen can show whose account it is before a password
 * is chosen. Consumes nothing. Every refusal is the same `invalid`.
 */
export async function checkAccountCode(code: string, flow: string): Promise<AccountCodeCheckResult> {
	if (!isPasswordFlow(flow)) return { outcome: "invalid" };
	const { ipAddress } = await clientContext();
	if (accountCodeAttemptsByIp.hit(throttleKeyFor(ipAddress))) return { outcome: "rate_limited" };

	const purpose = FLOW_PURPOSE[flow];
	const live = await prisma.$transaction((tx) => findLiveAccountCode(tx, code, purpose));
	if (!live || !eligible(purpose, live.user)) return { outcome: "invalid" };
	return { outcome: "ready", name: live.user.name, email: live.user.email };
}

/**
 * Sets a password with a one-time code, in ONE transaction:
 * lock the code → check it and the account → set the password → (invite)
 * activate the account → spend the code and withdraw any others → end every
 * session of the account → audit.
 *
 * Because the password, the account status, the code and the audit row all live
 * in this database, they commit or fail together. The old e-mailed flow could
 * not do that (the password lived in Supabase), and it needed a containment
 * cookie for the gap; there is no gap now.
 */
export async function completeAccountSetup(
	_prevState: PasswordUpdateResult | null,
	formData: FormData,
): Promise<PasswordUpdateResult> {
	const flow = String(formData.get("flow") ?? "");
	if (!isPasswordFlow(flow)) return { outcome: "invalid" };
	const { ipAddress } = await clientContext();
	if (accountCodeAttemptsByIp.hit(throttleKeyFor(ipAddress))) {
		return { outcome: "failed", message: RESET_COPY.rateLimited };
	}

	const purpose = FLOW_PURPOSE[flow];
	const code = String(formData.get("code") ?? "");
	const password = String(formData.get("password") ?? "");
	const confirm = String(formData.get("confirm") ?? "");
	if (password !== confirm) return { outcome: "failed", message: "The two passwords do not match." };
	if (password.length > MAX_PASSWORD_LENGTH) {
		return { outcome: "failed", message: `Use a password of at most ${MAX_PASSWORD_LENGTH} characters.` };
	}

	// scrypt is slow on purpose; do it before any row is locked.
	const passwordHash = await hashPassword(password);

	type Outcome = PasswordUpdateResult;
	const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
		const live = await findLiveAccountCode(tx, code, purpose, { lock: true });
		if (!live || !eligible(purpose, live.user)) return { outcome: "invalid" };
		if (!allRulesMet(password, live.user.email)) {
			return { outcome: "failed", message: `That password does not meet the requirements. ${PASSWORD_RULES_SENTENCE}` };
		}

		const now = new Date();
		const claimed = await tx.user.updateMany({
			where: { id: live.userId, status: purpose === "INVITE" ? "PENDING_ACTIVATION" : "ACTIVE" },
			data: {
				passwordHash,
				passwordChangedAt: now,
				...(purpose === "INVITE" ? { status: "ACTIVE" as const, activatedAt: now } : {}),
			},
		});
		if (claimed.count !== 1) return { outcome: "invalid" };

		await tx.accountCode.update({ where: { id: live.id }, data: { usedAt: now } });
		await tx.accountCode.updateMany({
			where: { userId: live.userId, usedAt: null, revokedAt: null },
			data: { revokedAt: now },
		});
		const sessionsEnded = await deleteUserSessions(tx, live.userId);
		await tx.activityLog.create({
			data: {
				userId: live.userId,
				orgId: live.user.orgId,
				entityType: "User",
				entityId: live.userId,
				action: purpose === "INVITE" ? "USER_ACTIVATED" : "PASSWORD_RESET_COMPLETED",
				details:
					purpose === "INVITE"
						? { method: "setup-code", status: { from: "PENDING_ACTIVATION", to: "ACTIVE" } }
						: { method: "reset-code", sessionsEnded },
				ipAddress,
			},
		});
		return { outcome: "updated" };
	});

	if (outcome.outcome === "updated") {
		// This browser may hold a session for the same account; it is gone now.
		(await cookies()).delete(SESSION_COOKIE);
	}
	return outcome;
}

/* =============================================================================
   CHANGE YOUR OWN PASSWORD
   ========================================================================== */

/**
 * A signed-in person replaces their own password, proving the current one
 * first. Every OTHER session of the account ends; this one continues, since it
 * just proved it knows the password.
 */
export async function changePassword(
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const current = await currentSession();
	if (!current) redirect("/login");
	const { user, sessionId } = current;
	const { ipAddress } = await clientContext();

	if (passwordChangeFailuresByUser.blocked(user.id)) {
		return { ok: false, formError: "Too many incorrect attempts. Wait 15 minutes before trying again." };
	}

	const currentPassword = String(formData.get("currentPassword") ?? "");
	const password = String(formData.get("password") ?? "");
	const confirm = String(formData.get("confirm") ?? "");

	const stored = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
	if (!(await verifyPassword(currentPassword, stored?.passwordHash))) {
		passwordChangeFailuresByUser.hit(user.id);
		return { ok: false, fieldErrors: { currentPassword: ["That is not your current password."] } };
	}
	passwordChangeFailuresByUser.clear(user.id);

	if (password.length > MAX_PASSWORD_LENGTH || !allRulesMet(password, user.email)) {
		return { ok: false, fieldErrors: { password: [`That password does not meet the requirements. ${PASSWORD_RULES_SENTENCE}`] } };
	}
	if (password !== confirm) return { ok: false, fieldErrors: { confirm: ["The two passwords do not match."] } };
	if (password === currentPassword) {
		return { ok: false, fieldErrors: { password: ["Choose a password different from the current one."] } };
	}

	const passwordHash = await hashPassword(password);
	await prisma.$transaction(async (tx) => {
		const now = new Date();
		await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: now } });
		const sessionsEnded = await deleteUserSessions(tx, user.id, { exceptSessionId: sessionId });
		await tx.activityLog.create({
			data: {
				userId: user.id,
				orgId: user.orgId,
				entityType: "User",
				entityId: user.id,
				action: "PASSWORD_CHANGED",
				details: { otherSessionsEnded: sessionsEnded },
				ipAddress,
			},
		});
	});
	return { ok: true, message: "Your password has been changed. Any other device signed in to this account has been signed out." };
}

/* =============================================================================
   REPLACE A TEMPORARY PASSWORD
   ========================================================================== */

/**
 * The first thing someone does after signing in with a password an
 * administrator chose for them. No current password is asked for: the session
 * was opened with it moments ago, and the account can reach nothing else until
 * this succeeds (the proxy and `getCurrentUser()` both send it here). Every
 * other session of the account ends, as for any password change.
 */
export async function replaceTemporaryPassword(
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const current = await currentSession();
	if (!current) redirect("/login");
	const { user, sessionId } = current;
	if (!user.mustChangePassword) redirect("/dashboard");
	const { ipAddress } = await clientContext();

	const password = String(formData.get("password") ?? "");
	const confirm = String(formData.get("confirm") ?? "");
	if (password.length > MAX_PASSWORD_LENGTH || !allRulesMet(password, user.email)) {
		return { ok: false, fieldErrors: { password: [`That password does not meet the requirements. ${PASSWORD_RULES_SENTENCE}`] } };
	}
	if (password !== confirm) return { ok: false, fieldErrors: { confirm: ["The two passwords do not match."] } };
	const stored = await prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
	if (await verifyPassword(password, stored?.passwordHash)) {
		return { ok: false, fieldErrors: { password: ["Choose a password different from the temporary one."] } };
	}

	const passwordHash = await hashPassword(password);
	await prisma.$transaction(async (tx) => {
		const now = new Date();
		await tx.user.update({
			where: { id: user.id },
			data: { passwordHash, passwordChangedAt: now, mustChangePassword: false, activatedAt: user.activatedAt ?? now },
		});
		const sessionsEnded = await deleteUserSessions(tx, user.id, { exceptSessionId: sessionId });
		await tx.activityLog.create({
			data: {
				userId: user.id,
				orgId: user.orgId,
				entityType: "User",
				entityId: user.id,
				action: "PASSWORD_CHANGED",
				details: { replacedTemporaryPassword: true, otherSessionsEnded: sessionsEnded },
				ipAddress,
			},
		});
	});
	redirect("/dashboard");
}
