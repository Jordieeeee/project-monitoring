/**
 * Local sign-in against a REAL PostgreSQL: invitations, one-time codes,
 * sessions, resets, password changes and deactivation, through the actual
 * server actions and the actual schema (check constraints, row locks,
 * transactions). Only `next/headers`, `next/cache` and `next/navigation` are
 * stand-ins, playing the part of one browser.
 *
 * 🔴 It refuses to run unless TWD_TEST_DATABASE_URL names a database on this
 * machine (127.0.0.1 or localhost) with every migration applied. It must never
 * point at the live system. Rows live in their own organisation, with
 * addresses at @twd-itest.test, and are removed before and after.
 *
 *   TWD_TEST_DATABASE_URL=postgresql://user:pass@127.0.0.1:5432/twd_test npm run test:integration
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => {
	const url = process.env.TWD_TEST_DATABASE_URL ?? "";
	if (!/^postgres(ql)?:\/\/[^@/]*@(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) {
		throw new Error(
			"Set TWD_TEST_DATABASE_URL to a disposable, fully migrated PostgreSQL database on 127.0.0.1 or localhost. This suite never runs against the live database.",
		);
	}
	// lib/prisma.ts reads DATABASE_URL when it is first imported.
	process.env.DATABASE_URL = url;
	process.env.NEXT_PUBLIC_SITE_URL = "https://twd-docs";
	return { cookies: new Map<string, string>(), ip: "10.20.30.40" };
});

vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
	redirect: (url: string) => {
		throw new Error(`REDIRECT:${url}`);
	},
}));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (name: string) => (browser.cookies.has(name) ? { name, value: browser.cookies.get(name)! } : undefined),
		set: (name: string, value: string) => void browser.cookies.set(name, value),
		delete: (name: string) => void browser.cookies.delete(name),
		has: (name: string) => browser.cookies.has(name),
	}),
	headers: async () => new Headers({ "x-forwarded-for": browser.ip, "user-agent": "integration-test" }),
}));

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashAccountCode, normaliseAccountCode } from "../account-code.mjs";
import { changePassword, checkAccountCode, completeAccountSetup, signIn, signOut } from "../actions";
import { resetThrottles } from "../lookups";
import { hashPassword } from "../password";
import { SESSION_COOKIE } from "../session";
import { deactivateUser, inviteUser, issueResetCode, issueSetupCode } from "@/lib/server/users/actions";
import { EMPTY_USER_ACTION_STATE } from "@/lib/types/users";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

const DOMAIN = "@twd-itest.test";
const ADMIN_PASSWORD = "admin-itest-password-1";
let orgId = "";
let adminId = "";

async function cleanUp() {
	const org = await prisma.organization.findFirst({ where: { name: "__itest8__ TWD" }, select: { id: true } });
	if (!org) return;
	await prisma.activityLog.deleteMany({ where: { orgId: org.id } });
	await prisma.accountCode.deleteMany({ where: { user: { orgId: org.id } } });
	await prisma.userSession.deleteMany({ where: { user: { orgId: org.id } } });
	await prisma.user.updateMany({ where: { orgId: org.id }, data: { invitedById: null, deactivatedById: null } });
	await prisma.user.deleteMany({ where: { orgId: org.id } });
	await prisma.organization.delete({ where: { id: org.id } });
}

function form(fields: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}

async function signInAs(email: string, password: string) {
	browser.cookies.clear();
	return signIn(null, form({ email, password }));
}

async function invite(name: string, local: string) {
	const result = await inviteUser(EMPTY_USER_ACTION_STATE, form({ name, email: `${local}${DOMAIN}`, role: "GM", orgId }));
	expect(result.ok, result.formError).toBe(true);
	return result.issuedCode!;
}

beforeAll(async () => {
	await cleanUp();
	const org = await prisma.organization.create({ data: { name: "__itest8__ TWD", type: "TWD" } });
	orgId = org.id;
	adminId = crypto.randomUUID();
	await prisma.user.create({
		data: {
			id: adminId,
			orgId,
			name: "Itest Administrator",
			username: `itest-admin-${adminId.slice(0, 6)}`,
			email: `admin${DOMAIN}`,
			role: "ADMIN",
			status: "ACTIVE",
			passwordHash: await hashPassword(ADMIN_PASSWORD),
		},
	});
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

beforeEach(async () => {
	resetThrottles();
	expect(await signInAs(`admin${DOMAIN}`, ADMIN_PASSWORD)).toEqual({ ok: true, mustChangePassword: false });
});

describe("signing in", () => {
	it("starts a session stored only as a hash, records the sign-in, and sets lastLogin", async () => {
		const token = browser.cookies.get(SESSION_COOKIE)!;
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		const sessions = await prisma.userSession.findMany({ where: { userId: adminId } });
		expect(sessions.some((session) => session.tokenHash === token)).toBe(false);
		const admin = await prisma.user.findUniqueOrThrow({ where: { id: adminId } });
		expect(admin.lastLogin).not.toBeNull();
		const audit = await prisma.activityLog.findFirst({ where: { userId: adminId, action: "USER_SIGNED_IN" }, orderBy: { createdAt: "desc" } });
		expect(audit?.ipAddress).toBe(browser.ip);
	});

	it("🔴 never returns the password hash with the signed-in user", async () => {
		const user = await getCurrentUser();
		expect(user.id).toBe(adminId);
		expect("passwordHash" in user).toBe(false);
	});

	it("🔴 answers a wrong password, an unknown address and a missing password identically", async () => {
		const answers = await Promise.all([
			signInAs(`admin${DOMAIN}`, "wrong-password-123"),
			signInAs(`nobody${DOMAIN}`, ADMIN_PASSWORD),
			signInAs(`admin${DOMAIN}`, ""),
		]);
		expect(answers).toEqual([{ ok: false, reason: "invalid" }, { ok: false, reason: "invalid" }, { ok: false, reason: "invalid" }]);
		expect(await prisma.activityLog.count({ where: { userId: adminId, action: "USER_SIGN_IN_FAILED" } })).toBeGreaterThan(0);
	});

	it("locks an address after repeated failures, whether or not it exists", async () => {
		for (const email of [`admin${DOMAIN}`, `ghost${DOMAIN}`]) {
			for (let attempt = 0; attempt < 8; attempt++) await signInAs(email, "wrong-password-123");
			expect(await signInAs(email, "wrong-password-123")).toEqual({ ok: false, reason: "rate_limited" });
		}
		expect(await signInAs(`admin${DOMAIN}`, ADMIN_PASSWORD)).toEqual({ ok: false, reason: "rate_limited" });
	});

	it("ends this browser's session on sign-out", async () => {
		const token = browser.cookies.get(SESSION_COOKIE)!;
		await expect(signOut()).rejects.toThrow("REDIRECT:/login");
		expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
		browser.cookies.set(SESSION_COOKIE, token);
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});
});

describe("inviting and activating an account", () => {
	it("creates the account, a hashed setup code and the audit row together", async () => {
		const issued = await invite("Itest Activation", "activation");
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `activation${DOMAIN}` } });
		expect(account.status).toBe("PENDING_ACTIVATION");
		const codes = await prisma.accountCode.findMany({ where: { userId: account.id } });
		expect(codes).toHaveLength(1);
		expect(codes[0].codeHash).toBe(hashAccountCode(normaliseAccountCode(issued.code)!));
		expect(issued.link).toBe(`https://twd-docs/set-password?code=${issued.code}`);
		expect(await prisma.activityLog.count({ where: { entityId: account.id, action: "USER_INVITED" } })).toBe(1);
	});

	it("lets the invited person set a password once, then sign in", async () => {
		const issued = await invite("Itest Newcomer", "newcomer");
		browser.cookies.clear();
		expect(await checkAccountCode(issued.code.toLowerCase(), "invite")).toEqual({
			outcome: "ready",
			name: "Itest Newcomer",
			email: `newcomer${DOMAIN}`,
		});
		const setup = form({ flow: "invite", code: issued.code, password: "kawayan-tanauan-9", confirm: "kawayan-tanauan-9" });
		expect(await completeAccountSetup(null, setup)).toEqual({ outcome: "updated" });
		expect(await completeAccountSetup(null, setup)).toEqual({ outcome: "invalid" });

		const account = await prisma.user.findUniqueOrThrow({ where: { email: `newcomer${DOMAIN}` } });
		expect(account.status).toBe("ACTIVE");
		expect(account.activatedAt).not.toBeNull();
		expect(await signInAs(`newcomer${DOMAIN}`, "kawayan-tanauan-9")).toEqual({ ok: true, mustChangePassword: false });
	});

	it("🔴 spends a code exactly once even when two submissions race", async () => {
		const issued = await invite("Itest Race", "race");
		browser.cookies.clear();
		const attempt = (password: string) =>
			completeAccountSetup(null, form({ flow: "invite", code: issued.code, password, confirm: password }));
		const results = await Promise.all([attempt("race-password-one-1"), attempt("race-password-two-2")]);
		expect(results.filter((result) => result.outcome === "updated")).toHaveLength(1);
		expect(results.filter((result) => result.outcome === "invalid")).toHaveLength(1);
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `race${DOMAIN}` } });
		expect(await prisma.activityLog.count({ where: { entityId: account.id, action: "USER_ACTIVATED" } })).toBe(1);
	});

	it("refuses an invite code on the reset screen", async () => {
		const issued = await invite("Itest Wrong Screen", "wrongscreen");
		browser.cookies.clear();
		expect(await checkAccountCode(issued.code, "recovery")).toEqual({ outcome: "invalid" });
	});

	it("keeps the code unspent when the password breaks the rules", async () => {
		const issued = await invite("Itest Weak", "weak");
		browser.cookies.clear();
		const weak = await completeAccountSetup(null, form({ flow: "invite", code: issued.code, password: "short1", confirm: "short1" }));
		expect(weak.outcome).toBe("failed");
		expect(await checkAccountCode(issued.code, "invite")).toMatchObject({ outcome: "ready" });
	});

	it("revokes the old setup code when a new one is issued, and throttles bursts", async () => {
		const first = await invite("Itest Reissue", "reissue");
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `reissue${DOMAIN}` } });
		// The invitation itself counts as an issuance, so an immediate second one waits.
		const tooSoon = await issueSetupCode(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(tooSoon.formError).toMatch(/Wait \d+ seconds?/);
		await prisma.accountCode.updateMany({ where: { userId: account.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
		const second = await issueSetupCode(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(second.ok).toBe(true);
		browser.cookies.clear();
		expect(await checkAccountCode(first.code, "invite")).toEqual({ outcome: "invalid" });
		expect(await checkAccountCode(second.issuedCode!.code, "invite")).toMatchObject({ outcome: "ready" });
	});
});

describe("resetting a forgotten password", () => {
	it("keeps the old password working until the code is used, then ends every session", async () => {
		const issued = await invite("Itest Forgetful", "forgetful");
		browser.cookies.clear();
		await completeAccountSetup(null, form({ flow: "invite", code: issued.code, password: "first-password-11", confirm: "first-password-11" }));
		expect(await signInAs(`forgetful${DOMAIN}`, "first-password-11")).toEqual({ ok: true, mustChangePassword: false });
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `forgetful${DOMAIN}` } });
		expect(await prisma.userSession.count({ where: { userId: account.id } })).toBe(1);

		await signInAs(`admin${DOMAIN}`, ADMIN_PASSWORD);
		const reset = await issueResetCode(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(reset.ok).toBe(true);
		expect(await prisma.userSession.count({ where: { userId: account.id } })).toBe(1);

		browser.cookies.clear();
		const done = await completeAccountSetup(null, form({ flow: "recovery", code: reset.issuedCode!.code, password: "second-password-22", confirm: "second-password-22" }));
		expect(done).toEqual({ outcome: "updated" });
		expect(await prisma.userSession.count({ where: { userId: account.id } })).toBe(0);
		expect(await signInAs(`forgetful${DOMAIN}`, "first-password-11")).toEqual({ ok: false, reason: "invalid" });
		expect(await signInAs(`forgetful${DOMAIN}`, "second-password-22")).toEqual({ ok: true, mustChangePassword: false });
	});

	it("will not issue a reset code to an account that is not active", async () => {
		await invite("Itest Pending", "pending");
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `pending${DOMAIN}` } });
		const refused = await issueResetCode(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(refused.ok).toBe(false);
	});
});

describe("changing your own password", () => {
	it("needs the current password, keeps this session and ends the others", async () => {
		const issued = await invite("Itest Changer", "changer");
		browser.cookies.clear();
		await completeAccountSetup(null, form({ flow: "invite", code: issued.code, password: "balete-old-pass-1", confirm: "balete-old-pass-1" }));
		await signInAs(`changer${DOMAIN}`, "balete-old-pass-1");
		const otherDevice = browser.cookies.get(SESSION_COOKIE)!;
		await signInAs(`changer${DOMAIN}`, "balete-old-pass-1");
		const thisDevice = browser.cookies.get(SESSION_COOKIE)!;

		const wrong = await changePassword(EMPTY_ACTION_STATE, form({ currentPassword: "not-it-123456", password: "balete-new-pass-2", confirm: "balete-new-pass-2" }));
		expect(wrong.fieldErrors?.currentPassword).toBeDefined();

		const changed = await changePassword(EMPTY_ACTION_STATE, form({ currentPassword: "balete-old-pass-1", password: "balete-new-pass-2", confirm: "balete-new-pass-2" }));
		expect(changed.ok).toBe(true);
		await expect(getCurrentUser()).resolves.toMatchObject({ email: `changer${DOMAIN}` });
		browser.cookies.set(SESSION_COOKIE, otherDevice);
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
		browser.cookies.set(SESSION_COOKIE, thisDevice);
		await expect(getCurrentUser()).resolves.toBeDefined();
	});
});

describe("deactivating an account", () => {
	it("🔴 ends every session and withdraws every unused code in the same step", async () => {
		const issued = await invite("Itest Leaver", "leaver");
		browser.cookies.clear();
		await completeAccountSetup(null, form({ flow: "invite", code: issued.code, password: "sambat-password-1", confirm: "sambat-password-1" }));
		await signInAs(`leaver${DOMAIN}`, "sambat-password-1");
		const leaverSession = browser.cookies.get(SESSION_COOKIE)!;
		const account = await prisma.user.findUniqueOrThrow({ where: { email: `leaver${DOMAIN}` } });

		await signInAs(`admin${DOMAIN}`, ADMIN_PASSWORD);
		await prisma.accountCode.updateMany({ where: { userId: account.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
		const reset = await issueResetCode(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(reset.ok).toBe(true);
		const result = await deactivateUser(account.id, EMPTY_USER_ACTION_STATE, new FormData());
		expect(result.ok).toBe(true);

		expect(await prisma.userSession.count({ where: { userId: account.id } })).toBe(0);
		expect(await prisma.accountCode.count({ where: { userId: account.id, usedAt: null, revokedAt: null } })).toBe(0);
		browser.cookies.set(SESSION_COOKIE, leaverSession);
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
		browser.cookies.clear();
		expect(await checkAccountCode(reset.issuedCode!.code, "recovery")).toEqual({ outcome: "invalid" });
		expect(await signInAs(`leaver${DOMAIN}`, "sambat-password-1")).toEqual({ ok: false, reason: "invalid" });
	});
});

describe("what the database itself refuses", () => {
	it("rejects a session or code whose stored value is not a SHA-256 hash", async () => {
		await expect(
			prisma.userSession.create({ data: { userId: adminId, tokenHash: "plaintext-token", expiresAt: new Date(Date.now() + 60_000) } }),
		).rejects.toThrow();
		await expect(
			prisma.accountCode.create({ data: { userId: adminId, purpose: "RESET", codeHash: "ABCD-EFGH", expiresAt: new Date(Date.now() + 60_000), issuedById: adminId } }),
		).rejects.toThrow();
	});
});
