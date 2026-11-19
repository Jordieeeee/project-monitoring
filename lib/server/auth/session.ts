import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { prisma } from "@/lib/prisma";

/**
 * Local sign-in sessions. Replaces Supabase Auth's sessions, so signing in no
 * longer needs the Internet.
 *
 * The browser holds a random 256-bit token in an httpOnly cookie. The database
 * holds only its SHA-256, so neither a copy of `user_sessions` nor a backup can
 * be replayed as somebody's session. Ending a session is deleting its row, which
 * takes effect on that browser's very next request: there is no long-lived
 * signed token that stays valid until it expires.
 */

export const SESSION_COOKIE = "twd-session";

/** Signed out after this long without a request: a working day plus slack. */
export const SESSION_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
/** Signed out after this long regardless of activity. */
export const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
/** `lastSeenAt` is written at most this often, not on every request. */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function newSessionToken(): { token: string; tokenHash: string } {
	const token = randomBytes(32).toString("base64url");
	return { token, tokenHash: hashSessionToken(token)! };
}

/** The stored form of a cookie value, or null for anything that cannot be one. */
export function hashSessionToken(token: string | null | undefined): string | null {
	if (!token || !TOKEN_PATTERN.test(token)) return null;
	return createHash("sha256").update(token).digest("hex");
}

/**
 * `Secure` whenever the site is served over HTTPS (production, behind Caddy).
 * Plain-HTTP development keeps working; browsers already treat localhost as a
 * secure context.
 */
export function sessionCookieOptions(expiresAt: Date) {
	return {
		httpOnly: true,
		sameSite: "lax" as const,
		secure: (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://"),
		path: "/",
		expires: expiresAt,
	};
}

export type SessionTimes = { createdAt: Date; lastSeenAt: Date; expiresAt: Date };

/** Whether a session may still be used at `now`. Pure, so the rules are tested directly. */
export function sessionState(session: SessionTimes, now: Date = new Date()): "valid" | "expired" | "idle" {
	if (now.getTime() >= session.expiresAt.getTime()) return "expired";
	if (now.getTime() - session.lastSeenAt.getTime() >= SESSION_IDLE_TIMEOUT_MS) return "idle";
	return "valid";
}

export function shouldTouch(lastSeenAt: Date, now: Date = new Date()): boolean {
	return now.getTime() - lastSeenAt.getTime() >= SESSION_TOUCH_INTERVAL_MS;
}

type Client = Pick<typeof prisma, "userSession">;

/** Creates a session row and returns the token for the cookie. Callers set the cookie. */
export async function createSession(
	client: Client,
	userId: string,
	context: { ipAddress: string | null; userAgent: string | null },
	now: Date = new Date(),
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
	const { token, tokenHash } = newSessionToken();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
	const session = await client.userSession.create({
		data: {
			userId,
			tokenHash,
			createdAt: now,
			lastSeenAt: now,
			expiresAt,
			ipAddress: context.ipAddress,
			userAgent: context.userAgent?.slice(0, 300) ?? null,
		},
		select: { id: true },
	});
	return { token, sessionId: session.id, expiresAt };
}

/**
 * The session a cookie names and the account behind it, or null. Says nothing
 * about whether the account may still sign in: callers check status and expiry,
 * because the proxy and `getCurrentUser()` respond to each case differently.
 */
export async function findSession(token: string | null | undefined) {
	const tokenHash = hashSessionToken(token);
	if (!tokenHash) return null;
	return prisma.userSession.findUnique({
		where: { tokenHash },
		select: {
			id: true,
			userId: true,
			createdAt: true,
			lastSeenAt: true,
			expiresAt: true,
			user: { include: { org: true } },
		},
	});
}

export async function touchSession(sessionId: string, now: Date = new Date()): Promise<void> {
	await prisma.userSession.updateMany({ where: { id: sessionId }, data: { lastSeenAt: now } });
}

export async function deleteSessionByToken(token: string | null | undefined): Promise<void> {
	const tokenHash = hashSessionToken(token);
	if (tokenHash) await prisma.userSession.deleteMany({ where: { tokenHash } });
}

/** Ends every session of one account, optionally keeping the caller's own. */
export async function deleteUserSessions(
	client: Client,
	userId: string,
	options: { exceptSessionId?: string } = {},
): Promise<number> {
	const result = await client.userSession.deleteMany({
		where: { userId, ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}) },
	});
	return result.count;
}
