import { describe, expect, it } from "vitest";

import {
	accountCodeExpiry,
	accountCodeLink,
	generateAccountCode,
	hashAccountCode,
	normaliseAccountCode,
} from "../account-code.mjs";
import { hashPassword, needsRehash, verifyPassword } from "../password";
import {
	hashSessionToken,
	newSessionToken,
	SESSION_IDLE_TIMEOUT_MS,
	sessionCookieOptions,
	sessionState,
	shouldTouch,
} from "../session";

describe("password hashing", () => {
	it("verifies the right password and nothing else", async () => {
		const stored = await hashPassword("kawayan-tanauan-7");
		expect(stored).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
		expect(await verifyPassword("kawayan-tanauan-7", stored)).toBe(true);
		expect(await verifyPassword("Kawayan-tanauan-7", stored)).toBe(false);
		expect(await verifyPassword("", stored)).toBe(false);
	});

	it("salts every hash, so equal passwords do not look equal", async () => {
		expect(await hashPassword("same-password-1")).not.toBe(await hashPassword("same-password-1"));
	});

	it("treats a missing or malformed hash as a wrong password, after doing the work", async () => {
		for (const stored of [null, undefined, "", "bcrypt$2b$10$abc", "scrypt$1$2$3$x$y"]) {
			const started = performance.now();
			expect(await verifyPassword("anything-at-all-1", stored)).toBe(false);
			// The full key derivation still ran (tens of milliseconds), so an
			// unknown address is not measurably faster than a wrong password.
			expect(performance.now() - started).toBeGreaterThan(5);
		}
	});

	it("matches the same password typed with different Unicode composition", async () => {
		const stored = await hashPassword("Piña-colada-2026");
		expect(await verifyPassword("Piña-colada-2026", stored)).toBe(true);
	});

	it("refuses absurdly long input instead of hashing it", async () => {
		const long = "a1".repeat(200);
		const stored = await hashPassword(long);
		expect(await verifyPassword(long, stored)).toBe(false);
	});

	it("knows when a stored hash is weaker than today's parameters", async () => {
		expect(needsRehash(await hashPassword("kawayan-tanauan-7"))).toBe(false);
		expect(needsRehash("scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86))).toBe(true);
		expect(needsRehash(null)).toBe(true);
	});
});

describe("one-time account codes", () => {
	it("are 20 Crockford characters in groups of four", () => {
		const code = generateAccountCode();
		expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
	});

	it("do not repeat", () => {
		const codes = new Set(Array.from({ length: 2000 }, generateAccountCode));
		expect(codes.size).toBe(2000);
	});

	it("survive the ways people copy them", () => {
		const code = "ABCD-EFGH-JKMN-PQRS-TVWX";
		const canonical = normaliseAccountCode(code);
		expect(canonical).toBe("ABCDEFGHJKMNPQRSTVWX");
		for (const typed of ["abcd efgh jkmn pqrs tvwx", " ABCDEFGHJKMNPQRSTVWX ", "abcd-efgh-jkmn-pqrs-tvwx"]) {
			expect(normaliseAccountCode(typed)).toBe(canonical);
		}
		// Letters Crockford reserves for misreadings map to the digits they resemble.
		expect(normaliseAccountCode("O0IL-0000-0000-0000-0000")).toBe("00110000000000000000");
	});

	it("reject anything that cannot be a code", () => {
		for (const typed of ["", "ABCD", "ABCD-EFGH-JKMN-PQRS-TVWU", "ABCD-EFGH-JKMN-PQRS-TVWX-Y", null, undefined]) {
			expect(normaliseAccountCode(typed)).toBeNull();
		}
	});

	it("are stored only as a SHA-256 of the canonical form", () => {
		const hash = hashAccountCode("ABCDEFGHJKMNPQRSTVWX");
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		expect(hash).not.toContain("ABCD");
		expect(hashAccountCode(normaliseAccountCode("abcd efgh jkmn pqrs tvwx")!)).toBe(hash);
	});

	it("last 72 hours for an invitation and 24 for a reset", () => {
		const now = new Date("2026-10-19T00:00:00.000Z");
		expect(accountCodeExpiry("INVITE", now).toISOString()).toBe("2026-10-22T00:00:00.000Z");
		expect(accountCodeExpiry("RESET", now).toISOString()).toBe("2026-10-20T00:00:00.000Z");
	});

	it("build links from the configured site address only", () => {
		expect(accountCodeLink("INVITE", "ABCD-EFGH-JKMN-PQRS-TVWX", "https://twd-docs/")).toBe(
			"https://twd-docs/set-password?code=ABCD-EFGH-JKMN-PQRS-TVWX",
		);
		expect(accountCodeLink("RESET", "X", "https://twd-docs")).toBe("https://twd-docs/reset-password?code=X");
		expect(accountCodeLink("RESET", "X", "")).toBeNull();
		expect(accountCodeLink("RESET", "X", "javascript:alert(1)")).toBeNull();
	});
});

describe("session tokens and timing", () => {
	it("are random, and stored only as a hash", () => {
		const first = newSessionToken();
		const second = newSessionToken();
		expect(first.token).not.toBe(second.token);
		expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(first.tokenHash).toBe(hashSessionToken(first.token));
		expect(first.tokenHash).not.toContain(first.token);
	});

	it("refuse to hash a cookie that is not a token", () => {
		for (const value of ["", "short", "a".repeat(44), "a".repeat(42) + "!", null, undefined]) {
			expect(hashSessionToken(value)).toBeNull();
		}
	});

	it("expire absolutely and when idle", () => {
		const now = new Date("2026-10-19T12:00:00.000Z");
		const base = { createdAt: new Date("2026-10-19T08:00:00.000Z"), lastSeenAt: new Date("2026-10-19T11:00:00.000Z"), expiresAt: new Date("2026-10-26T08:00:00.000Z") };
		expect(sessionState(base, now)).toBe("valid");
		expect(sessionState({ ...base, expiresAt: now }, now)).toBe("expired");
		expect(sessionState({ ...base, lastSeenAt: new Date(now.getTime() - SESSION_IDLE_TIMEOUT_MS) }, now)).toBe("idle");
	});

	it("record activity at most every five minutes", () => {
		const now = new Date("2026-10-19T12:00:00.000Z");
		expect(shouldTouch(new Date(now.getTime() - 4 * 60_000), now)).toBe(false);
		expect(shouldTouch(new Date(now.getTime() - 5 * 60_000), now)).toBe(true);
	});

	it("use an httpOnly, SameSite cookie that is Secure behind HTTPS", () => {
		const previous = process.env.NEXT_PUBLIC_SITE_URL;
		try {
			process.env.NEXT_PUBLIC_SITE_URL = "https://twd-docs";
			expect(sessionCookieOptions(new Date())).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true, path: "/" });
			process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
			expect(sessionCookieOptions(new Date()).secure).toBe(false);
		} finally {
			if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
			else process.env.NEXT_PUBLIC_SITE_URL = previous;
		}
	});
});
