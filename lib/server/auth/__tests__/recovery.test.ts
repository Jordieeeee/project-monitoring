/**
 * The recovery server actions, against mocked Supabase and Prisma.
 *
 * The live-database counterpart is `recovery.integration.test.ts`; this file
 * covers the rules that can be stated without one — above all the enumeration
 * invariant, which is easiest to prove exactly here, by running the SAME action
 * against a world where the account exists and one where it does not and
 * requiring the two results to be indistinguishable.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const KNOWN_EMAIL = "gm@tanauanwd.gov.ph";
const KNOWN_ID = "504c07c4-ff20-4e2a-a0b8-9d0a4088a05c";
const UNKNOWN_EMAIL = "nobody@example.test";
const TWD_ORG = "org-twd";

const world = {
	/** Rows `auth.users` returns for the queried address. */
	authRows: [] as Array<{ id: string }>,
	appUser: null as { id: string; orgId: string; status: string } | null,
	/** Error `resetPasswordForEmail` returns, if any. */
	sendError: null as { message: string } | null,
	recoveryCookie: true as boolean,
	/** Which flow the containment cookie names. */
	accessFlow: "recovery" as string,
	sessionUser: null as { id: string; email: string } | null,
	updateError: null as { message: string } | null,
};

type LogCall = { data: Record<string, unknown> };

const activityLogCreate = vi.fn(async (_args: LogCall) => ({}));
const queryRaw = vi.fn(async (..._args: unknown[]) => world.authRows);
const userFindUnique = vi.fn(async () => world.appUser ? { ...world.appUser, role: "GM", org: { type: "TWD" } } : null);

vi.mock("@/lib/prisma", () => ({
	prisma: {
		$queryRaw: (...args: unknown[]) => queryRaw(...args),
		user: { findUnique: () => userFindUnique() },
		activityLog: { create: (args: LogCall) => activityLogCreate(args) },
	},
}));

const resetPasswordForEmail = vi.fn(async () => ({ error: world.sendError }));
const verifyOtp = vi.fn(async () => ({
	data: { user: world.sessionUser, session: world.sessionUser ? {} : null },
	error: null as { message: string; code?: string } | null,
}));
const updateUser = vi.fn(async () => ({ error: world.updateError }));
const signOutMock = vi.fn(async () => ({ error: null }));
const getUser = vi.fn(async () => ({ data: { user: world.sessionUser } }));

vi.mock("@supabase/supabase-js", () => ({
	createClient: () => ({ auth: { resetPasswordForEmail } }),
}));

vi.mock("@/lib/supabase/server", () => ({
	createClient: async () => ({
		auth: { verifyOtp, updateUser, signOut: signOutMock, getUser },
	}),
}));

const cookieSet = vi.fn();
const cookieDelete = vi.fn();

vi.mock("next/headers", () => ({
	headers: async () => ({ get: (name: string) => (name === "x-forwarded-for" ? "203.0.113.7" : null) }),
	cookies: async () => ({
		// The containment cookie's VALUE is the flow. `completePasswordSetup`
		// reads it to decide what completing the form does, so a test that
		// returned a bare "1" would be testing a cookie the action rejects.
		get: (name: string) =>
			name === "twd-account-access" && world.recoveryCookie
				? { name, value: world.accessFlow }
				: undefined,
		set: (...args: unknown[]) => cookieSet(...(args as [])),
		delete: (...args: unknown[]) => cookieDelete(...(args as [])),
	}),
}));

vi.mock("next/navigation", () => ({
	redirect: vi.fn(() => {
		throw new Error("NEXT_REDIRECT");
	}),
}));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
process.env.NEXT_PUBLIC_SITE_URL = "https://monitoring.tanauanwd.gov.ph";

/*
  The constant-timing floor is real and enforced, which at its production value
  of 1200ms would cost this suite forty seconds to assert things that are not
  about timing. It is shortened here and RAISED BACK for the one test that is
  about timing, so the equalisation property is still proved against a floor
  the action actually enforces — only its size changes.
*/
const TEST_FLOOR_MS = 30;
process.env.PASSWORD_RESET_TIME_FLOOR_MS = String(TEST_FLOOR_MS);

const {
	confirmAccessLink,
	requestPasswordReset,
	completePasswordSetup,
} = await import("../actions");
const { resetThrottle } = await import("../lookups");

/** The floor the timing test raises back to. */
const FLOOR_MS = 400;

function formOf(entries: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(entries)) data.set(key, value);
	return data;
}

/** Put the world in the state where KNOWN_EMAIL is a live, issued account. */
function accountExists() {
	world.authRows = [{ id: KNOWN_ID }];
	world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "ACTIVE" };
}

function accountDoesNotExist() {
	world.authRows = [];
	world.appUser = null;
}

beforeEach(() => {
	vi.clearAllMocks();
	resetThrottle();
	world.sendError = null;
	world.recoveryCookie = true;
	world.accessFlow = "recovery";
	world.sessionUser = { id: KNOWN_ID, email: KNOWN_EMAIL };
	world.updateError = null;
	accountDoesNotExist();
});

/* =============================================================================
   🔴 ENUMERATION
   ========================================================================== */

describe("requesting a link cannot reveal whether an account exists", () => {
	it("returns a byte-identical result for a known and an unknown address", async () => {
		accountExists();
		const known = await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));

		resetThrottle();
		accountDoesNotExist();
		const unknown = await requestPasswordReset(
			null,
			formOf({ email: UNKNOWN_EMAIL }),
		);

		expect(known).toEqual({ outcome: "sent" });
		expect(unknown).toEqual({ outcome: "sent" });
		expect(JSON.stringify(known)).toBe(JSON.stringify(unknown));
	}, 10_000);

	it("returns `sent` for a deactivated account", async () => {
		// Deactivation is an internal fact about the account and must not become
		// visible through the recovery form.
		world.authRows = [{ id: KNOWN_ID }];
		world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "DEACTIVATED" };

		expect(await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }))).toEqual(
			{ outcome: "sent" },
		);
	}, 10_000);

	it("returns `sent` for an auth account with no application user row", async () => {
		world.authRows = [{ id: KNOWN_ID }];
		world.appUser = null;

		expect(await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }))).toEqual(
			{ outcome: "sent" },
		);
	}, 10_000);

	it("🔴 folds Supabase's own rate-limit error into `sent`", async () => {
		// Supabase only rate-limits sends that actually HAPPEN, so surfacing its
		// 429 would mean "rate limited" == "this address exists". Our own
		// per-caller counter is the only thing allowed to produce that state.
		accountExists();
		world.sendError = { message: "For security purposes, email rate limit exceeded" };

		expect(await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }))).toEqual(
			{ outcome: "sent" },
		);
	}, 10_000);

	it("returns `sent` for an empty or malformed address", async () => {
		expect(await requestPasswordReset(null, formOf({ email: "" }))).toEqual({
			outcome: "sent",
		});
		resetThrottle();
		expect(await requestPasswordReset(null, formOf({ email: "not-an-email" }))).toEqual(
			{ outcome: "sent" },
		);
	}, 10_000);

	it("🔴 holds both paths to the same timing floor", async () => {
		// A floor big enough that the difference between the two code paths is
		// far smaller than it, which is exactly the production condition.
		process.env.PASSWORD_RESET_TIME_FLOOR_MS = String(FLOOR_MS);
		try {
			accountExists();
			const startKnown = Date.now();
			await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));
			const knownMs = Date.now() - startKnown;

			resetThrottle();
			accountDoesNotExist();
			const startUnknown = Date.now();
			await requestPasswordReset(null, formOf({ email: UNKNOWN_EMAIL }));
			const unknownMs = Date.now() - startUnknown;

			// The slow path does four round trips and the fast path one; without
			// the floor that gap is measurable from outside and is as good an
			// oracle as an error message.
			expect(knownMs).toBeGreaterThanOrEqual(FLOOR_MS - 20);
			expect(unknownMs).toBeGreaterThanOrEqual(FLOOR_MS - 20);
			// And they are indistinguishable from each other.
			expect(Math.abs(knownMs - unknownMs)).toBeLessThan(FLOOR_MS / 4);
		} finally {
			process.env.PASSWORD_RESET_TIME_FLOOR_MS = String(TEST_FLOOR_MS);
		}
	}, 10_000);

	it("still asks Supabase to send for an address it has no row for", async () => {
		// The send is attempted either way, so the outbound request pattern from
		// this server does not distinguish the two cases either.
		accountDoesNotExist();
		await requestPasswordReset(null, formOf({ email: UNKNOWN_EMAIL }));
		expect(resetPasswordForEmail).toHaveBeenCalledWith(UNKNOWN_EMAIL, {
			redirectTo: "https://monitoring.tanauanwd.gov.ph/reset-password",
		});
	}, 10_000);
});

/* =============================================================================
   AUDIT
   ========================================================================== */

describe("audit", () => {
	it("records a request against the account it concerns", async () => {
		accountExists();
		await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));

		expect(activityLogCreate).toHaveBeenCalledTimes(1);
		const { data } = activityLogCreate.mock.calls[0][0];
		expect(data.userId).toBe(KNOWN_ID);
		expect(data.orgId).toBe(TWD_ORG);
		expect(data.entityType).toBe("User");
		expect(data.entityId).toBe(KNOWN_ID);
		expect(data.action).toBe("PASSWORD_RESET_REQUESTED");
		expect(data.ipAddress).toBe("203.0.113.7");
	}, 10_000);

	it("never records the address that was typed", async () => {
		// It is either the user's own — already on the row — or an attacker's
		// guess, and storing guesses turns the audit log into a list of
		// addresses somebody probed.
		accountExists();
		await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));
		expect(JSON.stringify(activityLogCreate.mock.calls[0])).not.toContain(
			KNOWN_EMAIL,
		);
	}, 10_000);

	it("writes nothing for an address with no account", async () => {
		accountDoesNotExist();
		await requestPasswordReset(null, formOf({ email: UNKNOWN_EMAIL }));
		expect(activityLogCreate).not.toHaveBeenCalled();
	}, 10_000);

	it("🔴 resolves the account through auth.users, not through users.email", async () => {
		// The two tables' email columns have drifted on every seeded account
		// (see `findAccountForRecovery`). A lookup on `users.email` would find
		// nothing for every real user, and the request would go unaudited.
		accountExists();
		await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));

		expect(queryRaw).toHaveBeenCalledTimes(1);
		const [strings] = queryRaw.mock.calls[0] as unknown as [string[]];
		expect(strings.join("")).toContain("auth.users");
		// And the app row is then found by ID.
		expect(userFindUnique).toHaveBeenCalledTimes(1);
	}, 10_000);

	it("records the completion against the same account", async () => {
		world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "ACTIVE" };
		await completePasswordSetup(
			null,
			formOf({ password: "kawayan-tanauan-7", confirm: "kawayan-tanauan-7" }),
		);

		const { data } = activityLogCreate.mock.calls[0][0];
		expect(data.action).toBe("PASSWORD_RESET_COMPLETED");
		expect(data.userId).toBe(KNOWN_ID);
		expect(data.entityType).toBe("User");
	});
});

/* =============================================================================
   THROTTLE
   ========================================================================== */

describe("rate limiting", () => {
	it("reports rate limiting from our own counter, not from the account", async () => {
		accountDoesNotExist();
		// Five are allowed; the sixth is over. Crucially the address here has NO
		// account, so reaching this state cannot imply one exists.
		for (let attempt = 0; attempt < 5; attempt += 1) {
			expect(
				(await requestPasswordReset(null, formOf({ email: UNKNOWN_EMAIL }))).outcome,
			).toBe("sent");
		}
		expect(
			(await requestPasswordReset(null, formOf({ email: UNKNOWN_EMAIL }))).outcome,
		).toBe("rate_limited");
	}, 30_000);

	it("counts the caller, not the address", async () => {
		accountDoesNotExist();
		for (let attempt = 0; attempt < 5; attempt += 1) {
			await requestPasswordReset(null, formOf({ email: `a${attempt}@example.test` }));
		}
		// A different address from the same IP is still over the limit — so
		// rotating addresses does not buy an attacker more probes.
		expect(
			(await requestPasswordReset(null, formOf({ email: "different@example.test" })))
				.outcome,
		).toBe("rate_limited");
	}, 30_000);

	it("does not look the address up once throttled", async () => {
		accountExists();
		for (let attempt = 0; attempt < 6; attempt += 1) {
			await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));
		}
		vi.clearAllMocks();
		await requestPasswordReset(null, formOf({ email: KNOWN_EMAIL }));
		// The throttle runs BEFORE the lookup, so a throttled request performs no
		// account-dependent work at all and has nothing to leak through timing.
		expect(queryRaw).not.toHaveBeenCalled();
		expect(resetPasswordForEmail).not.toHaveBeenCalled();
	}, 30_000);
});

/* =============================================================================
   THE EXCHANGE
   ========================================================================== */

describe("redeeming the link", () => {
	it("uses verifyOtp, never the PKCE exchange", async () => {
		// PKCE stores its verifier in the browser that REQUESTED the link, so
		// `exchangeCodeForSession` fails whenever the mail is opened on another
		// device — which is the normal case for emailed recovery.
		await confirmAccessLink("token-hash-abc", "recovery");
		expect(verifyOtp).toHaveBeenCalledWith({
			token_hash: "token-hash-abc",
			type: "recovery",
		});
	});

	it("sets the containment cookie, httpOnly", async () => {
		await confirmAccessLink("token-hash-abc", "recovery");
		const [name, value, options] = cookieSet.mock.calls[0] as [
			string,
			string,
			Record<string, unknown>,
		];
		expect(name).toBe("twd-account-access");
		// The VALUE is the flow, not a bare marker — that is what stops a
		// recovery session reaching /set-password and the reverse.
		expect(value).toBe("recovery");
		expect(options.httpOnly).toBe(true);
		expect(options.sameSite).toBe("lax");
		expect(options.path).toBe("/");
	});

	it("returns the verified address, not one taken from the URL", async () => {
		const result = await confirmAccessLink("token-hash-abc", "recovery");
		expect(result).toEqual({ outcome: "ready", email: KNOWN_EMAIL });
	});

	it("rejects an empty token without calling Supabase", async () => {
		expect(await confirmAccessLink("", "recovery")).toEqual({ outcome: "expired" });
		expect(verifyOtp).not.toHaveBeenCalled();
	});

	it("maps a spent token onto the dead-link state and sets no cookie", async () => {
		verifyOtp.mockResolvedValueOnce({
			data: { user: null, session: null },
			error: { message: "Token has expired or is invalid", code: "otp_expired" },
		});
		expect(await confirmAccessLink("stale", "recovery")).toEqual({ outcome: "expired" });
		expect(cookieSet).not.toHaveBeenCalled();
	});
});

/* =============================================================================
   SETTING THE PASSWORD
   ========================================================================== */

describe("setting the new password", () => {
  beforeEach(() => accountExists());
	const GOOD = "kawayan-tanauan-7";

	it("🔴 refuses without the recovery cookie", async () => {
		// Otherwise this action is a "change my password without knowing the
		// current one" endpoint for any signed-in user, reachable by direct POST.
		world.recoveryCookie = false;
		expect(
			await completePasswordSetup(
				null,
				formOf({ password: GOOD, confirm: GOOD }),
			),
		).toEqual({ outcome: "expired" });
		expect(updateUser).not.toHaveBeenCalled();
	});

	it("refuses without a session", async () => {
		world.sessionUser = null;
		expect(
			await completePasswordSetup(
				null,
				formOf({ password: GOOD, confirm: GOOD }),
			),
		).toEqual({ outcome: "expired" });
		expect(updateUser).not.toHaveBeenCalled();
	});

	it("🔴 re-validates the rules server-side", async () => {
		// The client disables its button, but a server action is reachable by
		// direct POST — the button is not the check.
		const result = await completePasswordSetup(
			null,
			formOf({ password: "short", confirm: "short" }),
		);
		expect(result.outcome).toBe("failed");
		expect(updateUser).not.toHaveBeenCalled();
	});

	it("🔴 re-checks that the two entries match server-side", async () => {
		const result = await completePasswordSetup(
			null,
			formOf({ password: GOOD, confirm: `${GOOD}x` }),
		);
		expect(result).toEqual({
			outcome: "failed",
			message: "The two passwords do not match.",
		});
		expect(updateUser).not.toHaveBeenCalled();
	});

	it("🔴 signs out with GLOBAL scope", async () => {
		world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "ACTIVE" };
		await completePasswordSetup(
			null,
			formOf({ password: GOOD, confirm: GOOD }),
		);
		// A local sign-out would end this browser's session and leave a stolen
		// refresh token working — the one session the reset was meant to kill.
		expect(signOutMock).toHaveBeenCalledWith({ scope: "global" });
	});

	it("orders the work so nothing is changed but unrecorded", async () => {
		world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "ACTIVE" };
		await completePasswordSetup(
			null,
			formOf({ password: GOOD, confirm: GOOD }),
		);

		const updatedAt = updateUser.mock.invocationCallOrder[0];
		const loggedAt = activityLogCreate.mock.invocationCallOrder[0];
		const signedOutAt = signOutMock.mock.invocationCallOrder[0];

		expect(updatedAt).toBeLessThan(loggedAt);
		// The audit row is written BEFORE the sign-out, so a failure there leaves
		// the session alive and the state legible rather than stranding the user
		// signed out and unlogged.
		expect(loggedAt).toBeLessThan(signedOutAt);
	});

	it("clears the containment cookie only after a successful update", async () => {
		world.appUser = { id: KNOWN_ID, orgId: TWD_ORG, status: "ACTIVE" };
		await completePasswordSetup(
			null,
			formOf({ password: GOOD, confirm: GOOD }),
		);
		expect(cookieDelete).toHaveBeenCalledWith("twd-account-access");

		vi.clearAllMocks();
		await completePasswordSetup(
			null,
			formOf({ password: "short", confirm: "short" }),
		);
		expect(cookieDelete).not.toHaveBeenCalled();
	});

	it("treats a dead session mid-flow as an expired link", async () => {
		world.updateError = { message: "JWT expired" };
		expect(
			await completePasswordSetup(
				null,
				formOf({ password: GOOD, confirm: GOOD }),
			),
		).toEqual({ outcome: "expired" });
		expect(signOutMock).not.toHaveBeenCalled();
	});
});
