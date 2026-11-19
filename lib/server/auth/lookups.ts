import "server-only";

import { headers } from "next/headers";

/* =============================================================================
   1. ADDRESSES
   ========================================================================== */

/** Addresses are stored trimmed and lowercased; a unique index on lower(email) enforces it. */
export function normaliseEmail(email: string): string {
	return email.trim().toLowerCase();
}

/* =============================================================================
   2. THROTTLES
   ========================================================================== */

/**
 * A sliding-window counter per key, in memory.
 *
 * In memory is a deliberate fit, not a shortcut: the application runs as ONE
 * process on the office server (deploy/README.md), so there is no second
 * instance for a shared store to coordinate with. A restart forgets the counts,
 * which costs an attacker nothing they could not get by waiting 15 minutes.
 */
export function createThrottle(limit: number, windowMs: number) {
	const hits = new Map<string, number[]>();
	const recent = (key: string, now: number) =>
		(hits.get(key) ?? []).filter((at) => at > now - windowMs);

	return {
		/** Records one attempt and reports whether the key is now over its limit. */
		hit(key: string, now = Date.now()): boolean {
			const times = recent(key, now);
			times.push(now);
			hits.set(key, times);
			// Opportunistic sweep so an unbounded key space cannot grow forever.
			if (hits.size > 5000) {
				for (const [other] of hits) if (!recent(other, now).length) hits.delete(other);
			}
			return times.length > limit;
		},
		/** Whether the key is already at its limit, without recording anything. */
		blocked(key: string, now = Date.now()): boolean {
			return recent(key, now).length >= limit;
		},
		clear(key: string): void {
			hits.delete(key);
		},
		reset(): void {
			hits.clear();
		},
	};
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** Every sign-in attempt from one address on the network. */
export const signInAttemptsByIp = createThrottle(30, FIFTEEN_MINUTES);
/**
 * Failed sign-ins per typed address, whether or not an account has it, so the
 * lockout message cannot reveal which addresses exist.
 */
export const signInFailuresByEmail = createThrottle(8, FIFTEEN_MINUTES);
/** Code look-ups and redemptions per network address. */
export const accountCodeAttemptsByIp = createThrottle(20, FIFTEEN_MINUTES);
/** Wrong current passwords when a signed-in person changes theirs. */
export const passwordChangeFailuresByUser = createThrottle(5, FIFTEEN_MINUTES);

export function throttleKeyFor(ip: string | null): string {
	// A missing forwarded-for is one shared bucket rather than an exemption.
	return ip ?? "unknown";
}

/** Reset every throttle. Tests only. */
export function resetThrottles(): void {
	for (const throttle of [signInAttemptsByIp, signInFailuresByEmail, accountCodeAttemptsByIp, passwordChangeFailuresByUser]) throttle.reset();
}

/**
 * The caller's address as Caddy reports it. Caddy sets X-Forwarded-For from
 * the connection it accepted, and the application listens only on 127.0.0.1,
 * so nothing but Caddy can reach it to forge the header.
 */
export async function clientContext(): Promise<{ ipAddress: string | null; userAgent: string | null }> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return {
		ipAddress: forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null,
		userAgent: headerList.get("user-agent"),
	};
}

/* =============================================================================
   3. CONSTANT-ISH TIMING
   ========================================================================== */

/**
 * The fastest any sign-in answer may arrive. The password hash is computed on
 * every path, but an account that exists also gets an audit row; the floor
 * keeps that difference from being measurable.
 */
export const SIGN_IN_TIME_FLOOR_MS = 400;

export async function holdUntilFloor(startedAt: number, floorMs: number): Promise<void> {
	const remaining = floorMs - (Date.now() - startedAt);
	if (remaining > 0) {
		await new Promise((resolve) => setTimeout(resolve, remaining));
	}
}
