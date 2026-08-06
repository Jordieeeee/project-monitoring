/**
 * Integration test — runs against the real database AND real Supabase Auth
 * (`npm run test:integration`).
 *
 * This is the only test that proves the flow actually works, because almost
 * everything that can go wrong here is a property of GoTrue rather than of our
 * code: whether a recovery token really is single-use, whether `verifyOtp`
 * really works without a PKCE verifier, whether a global sign-out really kills
 * a refresh token issued before it.
 *
 * IT OPERATES ON A DISPOSABLE ACCOUNT OF ITS OWN. A `__itest6__` organisation,
 * an application user row, and a REAL auth user created through the admin API,
 * all removed before and after the run. It never touches the seeded accounts —
 * a test that reset `gm@tanauanwd.gov.ph`'s password would lock a person out
 * of the system.
 *
 * IT FAILS LOUDLY rather than skipping when `SUPABASE_SECRET_KEY` is absent,
 * for the same reason the attachment suite does: a recovery flow reported as
 * "passing" because its only real test quietly opted out is worse than no test.
 *
 * NO EMAIL IS SENT BY THE MAIN PATH. `admin.generateLink` produces the same
 * `hashed_token` the mailer would have embedded, so the token half of the flow
 * is exercised end to end without depending on SMTP. One test does call the
 * real request action, which attempts exactly one send to an `@example.com`
 * address — that is deliberate, because folding a send failure into the
 * ordinary success outcome is itself a security property worth testing against
 * the live service.
 */

import { randomUUID } from "node:crypto";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

config({ path: ".env.local" });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SECRET_KEY =
	process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SECRET_KEY || !PUBLISHABLE_KEY) {
	throw new Error(
		"Password-recovery integration tests need NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in .env.local. Refusing to skip: an unrun recovery test reads as a passing one.",
	);
}

// The site URL is deployment config; the flow refuses to build a link without
// it, so the suite supplies one rather than depending on the developer's env.
process.env.NEXT_PUBLIC_SITE_URL ??= "http://localhost:3000";
// Keep the constant-time floor from adding a second and a half per call. The
// floor's behaviour is asserted in the hermetic suite.
process.env.PASSWORD_RESET_TIME_FLOOR_MS = "20";

/* =============================================================================
   AN IN-MEMORY COOKIE JAR
   `@supabase/ssr`'s server client stores the session in `cookies()`, and the
   recovery actions read the containment cookie from the same place. Faking it
   with a real jar — rather than stubbing each call — is what lets `verifyOtp`
   write a session that `getUser()` then reads back, in process, exactly as it
   would across a request boundary.
   ========================================================================== */

type Cookie = { name: string; value: string };

const jar = new Map<string, string>();

const cookieStore = {
	getAll: (): Cookie[] =>
		[...jar.entries()].map(([name, value]) => ({ name, value })),
	get: (name: string): Cookie | undefined =>
		jar.has(name) ? { name, value: jar.get(name)! } : undefined,
	set: (...args: unknown[]) => {
		// Called both as set(name, value, options) and as set({ name, value }).
		if (typeof args[0] === "string") {
			jar.set(args[0], String(args[1] ?? ""));
		} else {
			const entry = args[0] as Cookie;
			jar.set(entry.name, entry.value);
		}
	},
	delete: (name: string) => {
		jar.delete(name);
	},
};

vi.mock("next/headers", () => ({
	cookies: async () => cookieStore,
	headers: async () => ({
		get: (name: string) => (name === "x-forwarded-for" ? "198.51.100.24" : null),
	}),
}));

vi.mock("next/navigation", () => ({
	redirect: vi.fn(() => {
		throw new Error("NEXT_REDIRECT");
	}),
}));

const { prisma } = await import("@/lib/prisma");
const {
	confirmAccessLink,
	requestPasswordReset,
	completePasswordSetup,
} = await import("../actions");
const { resetThrottle } = await import("../lookups");
const { updateSession } = await import("@/lib/supabase/proxy");
const { ACCESS_COOKIE_NAME } = await import("@/lib/password-reset");

const admin = createSupabaseClient(SUPABASE_URL, SECRET_KEY, {
	auth: { persistSession: false, autoRefreshToken: false },
});

const PREFIX = "__itest6__";
const EMAIL = `${PREFIX}${Date.now()}@example.com`;
const OLD_PASSWORD = "old-kawayan-tanauan-2026";
const NEW_PASSWORD = "new-kawayan-tanauan-2026";

let orgId: string;
let userId: string;
/** A refresh token minted BEFORE the reset — the one that must not survive. */
let staleRefreshToken: string;

function formOf(entries: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(entries)) data.set(key, value);
	return data;
}

/** A fresh recovery token for this account, as the mailer would have embedded. */
async function mintRecoveryToken(): Promise<string> {
	const { data, error } = await admin.auth.admin.generateLink({
		type: "recovery",
		email: EMAIL,
	});
	if (error || !data.properties?.hashed_token) {
		throw new Error(`Could not mint a recovery token: ${error?.message}`);
	}
	return data.properties.hashed_token;
}

async function cleanUp() {
	const users = await prisma.user.findMany({
		where: { email: { startsWith: PREFIX } },
		select: { id: true },
	});
	const ids = users.map((user) => user.id);

	if (ids.length > 0) {
		await prisma.activityLog.deleteMany({ where: { userId: { in: ids } } });
		await prisma.user.deleteMany({ where: { id: { in: ids } } });
	}
	await prisma.organization.deleteMany({
		where: { name: { startsWith: PREFIX } },
	});

	// The auth user last: the application row references it by id.
	for (const id of ids) {
		await admin.auth.admin.deleteUser(id).catch(() => undefined);
	}
}

beforeAll(async () => {
	await cleanUp();
	resetThrottle();

	const { data, error } = await admin.auth.admin.createUser({
		email: EMAIL,
		password: OLD_PASSWORD,
		email_confirm: true,
	});
	if (error || !data.user) {
		throw new Error(`Could not create the test auth user: ${error?.message}`);
	}
	userId = data.user.id;

	const org = await prisma.organization.create({
		data: { name: `${PREFIX} TWD ${randomUUID().slice(0, 8)}`, type: "TWD" },
	});
	orgId = org.id;

	await prisma.user.create({
		data: {
			id: userId,
			orgId,
			name: `${PREFIX} Recovery Subject`,
			email: EMAIL,
			role: "GM",
		},
	});

	// The session that must be dead by the end — as if it were an attacker's,
	// or the user's own phone.
	const bystander = createSupabaseClient(SUPABASE_URL!, PUBLISHABLE_KEY!, {
		auth: { persistSession: false, autoRefreshToken: false },
	});
	const signIn = await bystander.auth.signInWithPassword({
		email: EMAIL,
		password: OLD_PASSWORD,
	});
	if (signIn.error || !signIn.data.session) {
		throw new Error(`Could not sign in as the test user: ${signIn.error?.message}`);
	}
	staleRefreshToken = signIn.data.session.refresh_token;
}, 60_000);

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
}, 60_000);

/* =============================================================================
   THE FULL PATH
   ========================================================================== */

describe("request → exchange → update → global sign-out", () => {
	it("records the request against the right user without revealing anything", async () => {
		jar.clear();
		resetThrottle();

		const result = await requestPasswordReset(null, formOf({ email: EMAIL }));

		// Whatever the mailer did — delivered, refused, rate-limited — the caller
		// is told the same thing.
		expect(result).toEqual({ outcome: "sent" });

		const logged = await prisma.activityLog.findFirst({
			where: { userId, action: "PASSWORD_RESET_REQUESTED" },
		});
		expect(logged).not.toBeNull();
		expect(logged!.entityType).toBe("User");
		expect(logged!.entityId).toBe(userId);
		expect(logged!.orgId).toBe(orgId);
		expect(logged!.ipAddress).toBe("198.51.100.24");
	}, 30_000);

	it("🔴 resolves the account through auth.users even when users.email differs", async () => {
		// The seeded accounts in this project have drifted between the two
		// tables. Proving the lookup survives that is the point: change the app
		// row's address and the audit must still land on the right user.
		const drifted = `${PREFIX}drifted-${Date.now()}@example.invalid`;
		await prisma.user.update({ where: { id: userId }, data: { email: drifted } });

		try {
			resetThrottle();
			await prisma.activityLog.deleteMany({
				where: { userId, action: "PASSWORD_RESET_REQUESTED" },
			});

			// Requested with the AUTH address, which no longer matches the app row.
			await requestPasswordReset(null, formOf({ email: EMAIL }));

			const logged = await prisma.activityLog.findFirst({
				where: { userId, action: "PASSWORD_RESET_REQUESTED" },
			});
			expect(logged).not.toBeNull();
		} finally {
			await prisma.user.update({ where: { id: userId }, data: { email: EMAIL } });
		}
	}, 30_000);

	it("exchanges a real token, sets containment, then updates and signs out globally", async () => {
		jar.clear();
		const tokenHash = await mintRecoveryToken();

		/* ── exchange ─────────────────────────────────────────────────────── */
		const exchanged = await confirmAccessLink(tokenHash, "recovery");
		expect(exchanged.outcome).toBe("ready");
		if (exchanged.outcome !== "ready") throw new Error("unreachable");
		expect(exchanged.email).toBe(EMAIL);

		// A real session now exists in the jar, and containment is on.
		// The cookie now carries WHICH restricted flow it belongs to, not merely
		// that there is one — see `ACCESS_COOKIE_NAME`.
		expect(jar.get(ACCESS_COOKIE_NAME)).toBe("recovery");
		expect(cookieStore.getAll().some((c) => c.name.startsWith("sb-"))).toBe(true);

		/* ── containment, against the real proxy ──────────────────────────── */
		for (const path of ["/dashboard", "/projects", "/reports", "/review", "/"]) {
			const response = await updateSession(requestFor(path));
			expect(response.status, `${path} should redirect`).toBe(307);
			expect(new URL(response.headers.get("location")!).pathname).toBe(
				"/reset-password",
			);
		}
		// And it is allowed to stay where it belongs.
		const allowed = await updateSession(requestFor("/reset-password"));
		expect(allowed.status).toBe(200);

		/* ── update ───────────────────────────────────────────────────────── */
		const updated = await completePasswordSetup(
			null,
			formOf({ password: NEW_PASSWORD, confirm: NEW_PASSWORD }),
		);
		expect(updated).toEqual({ outcome: "updated" });

		// Containment lifted, so the confirmation screen is reachable.
		expect(jar.get(ACCESS_COOKIE_NAME)).toBeUndefined();

		/* ── audit ────────────────────────────────────────────────────────── */
		const completion = await prisma.activityLog.findFirst({
			where: { userId, action: "PASSWORD_RESET_COMPLETED" },
		});
		expect(completion).not.toBeNull();
		expect(completion!.entityType).toBe("User");
		expect(completion!.entityId).toBe(userId);
		expect(completion!.orgId).toBe(orgId);

		/* ── the new password works ───────────────────────────────────────── */
		const fresh = createSupabaseClient(SUPABASE_URL!, PUBLISHABLE_KEY!, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const signIn = await fresh.auth.signInWithPassword({
			email: EMAIL,
			password: NEW_PASSWORD,
		});
		expect(signIn.error).toBeNull();
		expect(signIn.data.session).not.toBeNull();

		/* ── 🔴 and the OLD session is dead ───────────────────────────────── */
		// This is the assertion the whole `scope: "global"` decision exists for.
		// With the default local scope this passes — the stolen token survives.
		const stale = createSupabaseClient(SUPABASE_URL!, PUBLISHABLE_KEY!, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const refreshed = await stale.auth.refreshSession({
			refresh_token: staleRefreshToken,
		});
		expect(refreshed.error).not.toBeNull();
		expect(refreshed.data.session).toBeNull();

		/* ── the old password is dead too ─────────────────────────────────── */
		const oldAttempt = await fresh.auth.signInWithPassword({
			email: EMAIL,
			password: OLD_PASSWORD,
		});
		expect(oldAttempt.error).not.toBeNull();
	}, 60_000);

	it("🔴 refuses a second use of the same token", async () => {
		jar.clear();
		const tokenHash = await mintRecoveryToken();

		const first = await confirmAccessLink(tokenHash, "recovery");
		expect(first.outcome).toBe("ready");

		jar.clear();
		const second = await confirmAccessLink(tokenHash, "recovery");
		// Which is exactly what a mail scanner would have caused had the token
		// been spent on page load instead of on a press.
		expect(["expired", "already_used"]).toContain(second.outcome);
		expect(jar.get(ACCESS_COOKIE_NAME)).toBeUndefined();
	}, 60_000);

	it("refuses a token that was never issued", async () => {
		jar.clear();
		const result = await confirmAccessLink("not-a-real-token-hash", "recovery");
		expect(["expired", "already_used"]).toContain(result.outcome);
	}, 30_000);

	it("🔴 refuses to set a password without the containment cookie", async () => {
		jar.clear();
		const tokenHash = await mintRecoveryToken();
		await confirmAccessLink(tokenHash, "recovery");

		// A real session is present, but the flow marker is gone — which is what
		// a direct POST to the action from an ordinary signed-in tab looks like.
		jar.delete(ACCESS_COOKIE_NAME);

		const result = await completePasswordSetup(
			null,
			formOf({ password: "another-kawayan-2026", confirm: "another-kawayan-2026" }),
		);
		expect(result).toEqual({ outcome: "expired" });

		// And the password really was not changed.
		const check = createSupabaseClient(SUPABASE_URL!, PUBLISHABLE_KEY!, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const attempt = await check.auth.signInWithPassword({
			email: EMAIL,
			password: "another-kawayan-2026",
		});
		expect(attempt.error).not.toBeNull();
	}, 60_000);
});

/* =============================================================================
   THE PROXY, WITHOUT A RECOVERY SESSION
   ========================================================================== */

describe("routing", () => {
	it("lets an anonymous caller reach all three recovery screens", async () => {
		jar.clear();
		for (const path of [
			"/forgot-password",
			"/reset-password",
			"/reset-password/done",
		]) {
			const response = await updateSession(requestFor(path));
			expect(response.status, path).toBe(200);
		}
	}, 30_000);

	it("still sends an anonymous caller away from the record", async () => {
		jar.clear();
		for (const path of ["/dashboard", "/projects", "/reports", "/review"]) {
			const response = await updateSession(requestFor(path));
			expect(response.status, path).toBe(307);
			expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
		}
	}, 30_000);
});

/**
 * A NextRequest carrying whatever is currently in the jar, so the proxy sees
 * the same cookies the actions have been writing.
 */
function requestFor(path: string) {
	const request = new NextRequest(`https://monitoring.test${path}`);
	for (const { name, value } of cookieStore.getAll()) {
		request.cookies.set(name, value);
	}
	return request;
}
