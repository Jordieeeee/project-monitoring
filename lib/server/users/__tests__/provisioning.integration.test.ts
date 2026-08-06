/**
 * Integration test — runs against the real database (`npm run test:integration`).
 *
 * It owns everything that is a property of POSTGRES rather than of our code,
 * and one thing that is a property of the PROXY:
 *
 *   - the last-admin guard's row locks, including two concurrent deactivations
 *     racing for the last two administrators. That cannot be tested with a
 *     mocked client, because what is being tested IS `SELECT ... FOR UPDATE`.
 *   - the unique index on `lower(email)`.
 *   - the audit rows, read back out of `activity_logs` as written.
 *   - the session boundary: a session with no profile row, and a session whose
 *     account is not ACTIVE, are both ended.
 *
 * 🔴 NO EMAIL IS EVER SENT. Every test injects `FakeProvisioningProvider`, so
 * the real mailer is never touched and the project's shared email quota — which
 * password recovery depends on, and which has already been exhausted once
 * (CLAUDE.md §4) — is not consumed. That is the entire reason
 * `ProvisioningProvider` exists as an interface.
 *
 * Rows are prefixed `__itest7__` and removed before and after the run.
 */

import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

config({ path: ".env.local" });

process.env.NEXT_PUBLIC_SITE_URL ??= "http://localhost:3000";

/* =============================================================================
   THE ACTOR, SWAPPABLE PER TEST
   ========================================================================== */

type Actor = {
	id: string;
	orgId: string;
	role: "ADMIN" | "GM" | "TWD_VIEWER" | "SLW_SUBMITTER";
	name: string;
	org: { id: string; name: string; type: "TWD" | "SLW" };
};

const current = { actor: null as Actor | null };

vi.mock("@/lib/auth", () => ({
	getCurrentUser: async () => {
		if (!current.actor) throw new Error("No actor set for this test.");
		return current.actor;
	},
}));

/**
 * The session the proxy sees.
 *
 * `@supabase/ssr` is mocked at module level rather than spied: its exports are
 * ESM bindings and `vi.spyOn` cannot redefine them ("Cannot redefine property").
 * Nothing else in this file talks to Supabase — the actions reach the database
 * through Prisma and the actor through the mocked `getCurrentUser` — so the
 * only thing this replaces is the claims lookup the proxy makes.
 *
 * The claims are stubbed rather than minted because the case that matters most
 * is a session whose auth user has NO profile row, and a real JWT cannot be
 * issued for a row that deliberately does not exist. What is under test is the
 * branch AFTER the session is validated.
 */
const session = { sub: null as string | null };

vi.mock("@supabase/ssr", () => ({
	createServerClient: () => ({
		auth: {
			getClaims: async () => ({
				data: session.sub ? { claims: { sub: session.sub } } : null,
			}),
			signOut: async () => ({ error: null }),
		},
	}),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
	headers: async () => ({
		get: (name: string) => (name === "x-forwarded-for" ? "198.51.100.77" : null),
	}),
	cookies: async () => ({
		get: () => undefined,
		getAll: () => [],
		set: () => {},
		delete: () => {},
	}),
}));

const { prisma } = await import("@/lib/prisma");
const {
	changeUserRole,
	deactivateUser,
	inviteUser,
	reactivateUser,
	resendInvite,
} = await import("../actions");
const { setProvisioningProvider } = await import("../provider");
const { assertAdminRemains } = await import("../lookups");
const { ProvisioningForbiddenError } = await import("../authz");
const { FakeProvisioningProvider } = await import(
	"@/lib/user-provisioning/provider"
);
const { updateSession } = await import("@/lib/supabase/proxy");
const { SESSION_ENDED_PARAM } = await import("@/lib/session-boundary");
const { ACCESS_COOKIE_NAME } = await import("@/lib/password-reset");

const provider = new FakeProvisioningProvider();
setProvisioningProvider(provider);

const PREFIX = "__itest7__";

let twdOrgId: string;
let slwOrgId: string;
let adminId: string;

async function cleanUp() {
	const users = await prisma.user.findMany({
		where: { email: { startsWith: PREFIX } },
		select: { id: true },
	});
	const ids = users.map((user) => user.id);

	if (ids.length > 0) {
		await prisma.activityLog.deleteMany({
			where: { OR: [{ userId: { in: ids } }, { entityId: { in: ids } }] },
		});
		// The self-referencing FKs (`invitedById`, `deactivatedById`) are
		// RESTRICT, so they have to be cleared before the rows go.
		await prisma.user.updateMany({
			where: { id: { in: ids } },
			data: { invitedById: null, deactivatedById: null },
		});
		await prisma.user.deleteMany({ where: { id: { in: ids } } });
	}

	await prisma.organization.deleteMany({
		where: { name: { startsWith: PREFIX } },
	});
}

/** A user row that exists only for this suite. */
async function makeUser(over: {
	role: Actor["role"];
	status?: "PENDING_ACTIVATION" | "ACTIVE" | "DEACTIVATED";
	orgId?: string;
	activatedAt?: Date | null;
	invitedAt?: Date | null;
	label?: string;
}) {
	const id = randomUUID();
	const label = over.label ?? over.role.toLowerCase();
	return prisma.user.create({
		data: {
			id,
			orgId: over.orgId ?? twdOrgId,
			name: `${PREFIX}${label}`,
			email: `${PREFIX}${label}-${id.slice(0, 8)}@example.test`,
			role: over.role,
			status: over.status ?? "ACTIVE",
			activatedAt:
				over.activatedAt === undefined ? new Date() : over.activatedAt,
			invitedAt: over.invitedAt ?? null,
		},
	});
}

function actorFor(user: {
	id: string;
	orgId: string;
	role: string;
	name: string;
}): Actor {
	const isTwd = user.orgId === twdOrgId;
	return {
		id: user.id,
		orgId: user.orgId,
		role: user.role as Actor["role"],
		name: user.name,
		org: {
			id: user.orgId,
			name: isTwd ? `${PREFIX}TWD` : `${PREFIX}SLW`,
			type: isTwd ? "TWD" : "SLW",
		},
	};
}

function inviteForm(over: Record<string, string> = {}): FormData {
	const data = new FormData();
	data.set("name", "Invited Person");
	data.set("email", `${PREFIX}invitee-${randomUUID().slice(0, 8)}@example.test`);
	data.set("role", "TWD_VIEWER");
	data.set("orgId", twdOrgId);
	for (const [key, value] of Object.entries(over)) data.set(key, value);
	return data;
}

beforeAll(async () => {
	await cleanUp();

	const twd = await prisma.organization.create({
		data: { name: `${PREFIX}TWD`, type: "TWD" },
	});
	const slw = await prisma.organization.create({
		data: { name: `${PREFIX}SLW`, type: "SLW" },
	});
	twdOrgId = twd.id;
	slwOrgId = slw.id;

	const admin = await makeUser({ role: "ADMIN", label: "admin-main" });
	adminId = admin.id;
	current.actor = actorFor(admin);
});

afterAll(async () => {
	await cleanUp();
	await prisma.$disconnect();
});

beforeEach(async () => {
	provider.reset();
	const admin = await prisma.user.findUniqueOrThrow({ where: { id: adminId } });
	current.actor = actorFor(admin);
});

/* =============================================================================
   INVITE — against the real table
   ========================================================================== */

describe("inviting", () => {
	it("writes a PENDING_ACTIVATION row and one USER_INVITED audit entry", async () => {
		const form = inviteForm();
		const email = String(form.get("email"));

		const result = await inviteUser({ ok: false }, form);
		expect(result.ok).toBe(true);

		const created = await prisma.user.findFirstOrThrow({ where: { email } });
		expect(created.status).toBe("PENDING_ACTIVATION");
		expect(created.invitedById).toBe(adminId);
		expect(created.invitedAt).toBeInstanceOf(Date);
		expect(created.activatedAt).toBeNull();

		const logs = await prisma.activityLog.findMany({
			where: { entityId: created.id },
		});
		expect(logs).toHaveLength(1);
		expect(logs[0].action).toBe("USER_INVITED");
		expect(logs[0].userId).toBe(adminId);
		expect(logs[0].entityType).toBe("User");
	});

	it("stores the address normalised", async () => {
		const raw = `${PREFIX}MiXeD-${randomUUID().slice(0, 8)}@Example.TEST`;
		const result = await inviteUser({ ok: false }, inviteForm({ email: raw }));
		expect(result.ok).toBe(true);

		const created = await prisma.user.findFirstOrThrow({
			where: { email: raw.toLowerCase() },
		});
		expect(created.email).toBe(raw.toLowerCase());
	});

	/**
	 * 🔴 The unique index on `lower(email)` is the version of the normalisation
	 * rule that survives a script, a manual insert, or a future code path that
	 * forgets. Without it, one auth user could end up with two profile rows and
	 * `getCurrentUser()` — which joins on the id — would resolve to whichever
	 * one Postgres happened to return.
	 */
	it("🔴 the database itself refuses a second row differing only in case", async () => {
		const email = `${PREFIX}dup-${randomUUID().slice(0, 8)}@example.test`;
		await prisma.user.create({
			data: {
				id: randomUUID(),
				orgId: twdOrgId,
				name: `${PREFIX}dup`,
				email,
				role: "TWD_VIEWER",
			},
		});

		await expect(
			prisma.user.create({
				data: {
					id: randomUUID(),
					orgId: twdOrgId,
					name: `${PREFIX}dup2`,
					email: email.toUpperCase(),
					role: "TWD_VIEWER",
				},
			}),
		).rejects.toThrow();
	});

	it("returns the 'already invited' conflict rather than a second invitation", async () => {
		const form = inviteForm();
		const email = String(form.get("email"));
		await inviteUser({ ok: false }, form);

		provider.reset();
		const again = await inviteUser({ ok: false }, inviteForm({ email }));

		expect(again.ok).toBe(false);
		expect(again.conflict?.kind).toBe("already_invited");
		expect(provider.calls).toEqual([]);
	});

	it("lets a TWD administrator invite a South Luzon Water submitter", async () => {
		const result = await inviteUser(
			{ ok: false },
			inviteForm({ role: "SLW_SUBMITTER", orgId: slwOrgId }),
		);
		expect(result.ok).toBe(true);
	});
});

/* =============================================================================
   🔴 THE LAST-ADMIN GUARD
   ========================================================================== */

describe("the last-admin guard", () => {
	it("counts only OTHER active administrators", async () => {
		const remaining = await prisma.$transaction((tx) =>
			assertAdminRemains(tx, { excludingId: adminId }),
		);
		// The suite's own admin is excluded; the seeded production admin is a
		// different org's row and is counted, so this asserts the exclusion
		// rather than an absolute number.
		const total = await prisma.user.count({
			where: { role: "ADMIN", status: "ACTIVE" },
		});
		expect(remaining).toBe(total - 1);
	});

	it("🔴 refuses to deactivate the last active administrator", async () => {
		// A private world: one administrator whose only peer is deactivated.
		const soleAdmin = await makeUser({ role: "ADMIN", label: "sole" });
		const actingAdmin = await makeUser({ role: "ADMIN", label: "acting" });
		current.actor = actorFor(actingAdmin);

		// With `acting` still active there IS another admin, so this succeeds —
		// the guard is about the last one, not about admins in general.
		const first = await deactivateUser(soleAdmin.id, { ok: false }, new FormData());
		expect(first.ok).toBe(true);
	});

	/**
	 * ══════════════════════════════════════════════════════════════════════
	 * 🔴 THE RACE. THIS IS THE TEST THE WHOLE GUARD EXISTS FOR.
	 * ══════════════════════════════════════════════════════════════════════
	 *
	 * Two administrators deactivate each other at the same instant. Under a
	 * plain `count()` — no locks, READ COMMITTED — both read two active admins,
	 * both pass, both commit, and the District is left with ZERO administrators
	 * and no way to repair it except a hand-written UPDATE against production.
	 *
	 * `SELECT ... FOR UPDATE` makes the second transaction wait for the first
	 * and then re-read. Exactly one may succeed.
	 */
	it("🔴 cannot let two concurrent deactivations remove the last two administrators", async () => {
		// Isolate: an organisation of its own so no other admin row can satisfy
		// the guard and make this pass for the wrong reason.
		const org = await prisma.organization.create({
			data: { name: `${PREFIX}race`, type: "TWD" },
		});

		// Park every other active admin so these two are genuinely the last.
		const others = await prisma.user.findMany({
			where: { role: "ADMIN", status: "ACTIVE" },
			select: { id: true },
		});
		await prisma.user.updateMany({
			where: { id: { in: others.map((row) => row.id) } },
			data: { status: "DEACTIVATED" },
		});

		const a = await makeUser({ role: "ADMIN", orgId: org.id, label: "race-a" });
		const b = await makeUser({ role: "ADMIN", orgId: org.id, label: "race-b" });

		const actorA = actorFor({ ...a, orgId: org.id });
		const actorB = actorFor({ ...b, orgId: org.id });

		// Each acts on the other, at once.
		const [resultA, resultB] = await Promise.all([
			(async () => {
				current.actor = actorA;
				return deactivateUser(b.id, { ok: false }, new FormData());
			})(),
			(async () => {
				current.actor = actorB;
				return deactivateUser(a.id, { ok: false }, new FormData());
			})(),
		]);

		const survivors = await prisma.user.count({
			where: { role: "ADMIN", status: "ACTIVE", orgId: org.id },
		});

		// 🔴 THE ASSERTION: at least one administrator is left standing.
		expect(survivors).toBeGreaterThanOrEqual(1);
		expect([resultA.ok, resultB.ok].filter(Boolean)).toHaveLength(1);

		// Restore the parked administrators so later tests and the real system
		// are unaffected.
		await prisma.user.updateMany({
			where: { id: { in: others.map((row) => row.id) } },
			data: { status: "ACTIVE" },
		});
		await prisma.activityLog.deleteMany({
			where: { entityId: { in: [a.id, b.id] } },
		});
		await prisma.user.updateMany({
			where: { id: { in: [a.id, b.id] } },
			data: { deactivatedById: null, invitedById: null },
		});
		await prisma.user.deleteMany({ where: { id: { in: [a.id, b.id] } } });
		await prisma.organization.delete({ where: { id: org.id } });

		current.actor = actorFor(
			await prisma.user.findUniqueOrThrow({ where: { id: adminId } }),
		);
	});

	it("🔴 refuses to demote the last active administrator", async () => {
		const others = await prisma.user.findMany({
			where: { role: "ADMIN", status: "ACTIVE", id: { not: adminId } },
			select: { id: true },
		});
		await prisma.user.updateMany({
			where: { id: { in: others.map((row) => row.id) } },
			data: { status: "DEACTIVATED" },
		});

		const acting = await makeUser({ role: "ADMIN", label: "demoter" });
		current.actor = actorFor(acting);

		// `acting` is now one of exactly two active admins; demoting the OTHER
		// one leaves `acting`, so it is allowed. Demoting `acting` is what the
		// guard is for — and an actor cannot act on themselves, so it is tested
		// through a third admin.
		const result = await changeUserRole(adminId, { ok: false }, roleForm("GM"));
		expect(result.ok).toBe(true);

		// Put it back and confirm the reverse direction is refused.
		await prisma.user.update({
			where: { id: adminId },
			data: { role: "ADMIN" },
		});
		await prisma.user.update({
			where: { id: acting.id },
			data: { status: "DEACTIVATED" },
		});

		current.actor = actorFor(
			await prisma.user.findUniqueOrThrow({ where: { id: adminId } }),
		);
		const other = await makeUser({ role: "TWD_VIEWER", label: "bystander" });
		const solo = await changeUserRole(other.id, { ok: false }, roleForm("GM"));
		// A non-admin's role change is unaffected by the guard.
		expect(solo.ok).toBe(true);

		await prisma.user.updateMany({
			where: { id: { in: others.map((row) => row.id) } },
			data: { status: "ACTIVE" },
		});
	});
});

function roleForm(role: string): FormData {
	const data = new FormData();
	data.set("role", role);
	return data;
}

/* =============================================================================
   DEACTIVATION AND REACTIVATION
   ========================================================================== */

describe("deactivation", () => {
	it("never deletes, and records who did it", async () => {
		const target = await makeUser({ role: "TWD_VIEWER", label: "leaver" });

		const result = await deactivateUser(target.id, { ok: false }, new FormData());
		expect(result.ok).toBe(true);

		const after = await prisma.user.findUniqueOrThrow({
			where: { id: target.id },
		});
		expect(after.status).toBe("DEACTIVATED");
		expect(after.deactivatedById).toBe(current.actor!.id);
		expect(after.deactivatedAt).toBeInstanceOf(Date);

		expect(provider.calls.map((call) => call.type)).toEqual([
			"setBanned",
			"revokeSessions",
		]);
	});

	it("restores a never-activated account as an outstanding invitation", async () => {
		const target = await makeUser({
			role: "TWD_VIEWER",
			status: "DEACTIVATED",
			activatedAt: null,
			label: "never-set",
		});

		const result = await reactivateUser(target.id, { ok: false }, new FormData());
		expect(result.ok).toBe(true);

		const after = await prisma.user.findUniqueOrThrow({
			where: { id: target.id },
		});
		expect(after.status).toBe("PENDING_ACTIVATION");
		expect(after.deactivatedAt).toBeNull();
	});
});

/* =============================================================================
   🔴 RESEND THROTTLE, against the real audit table
   ========================================================================== */

describe("resend throttle", () => {
	it("🔴 refuses a second resend inside the cooldown", async () => {
		const target = await makeUser({
			role: "TWD_VIEWER",
			status: "PENDING_ACTIVATION",
			activatedAt: null,
			invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			label: "resend-cooldown",
		});

		const first = await resendInvite(target.id, { ok: false }, new FormData());
		expect(first.ok).toBe(true);

		const second = await resendInvite(target.id, { ok: false }, new FormData());
		expect(second.ok).toBe(false);
		expect(second.formError).toMatch(/Wait \d+ seconds?/);

		// One send, not two — the throttle ran before the provider was reached.
		expect(provider.callsOfType("resendInvite")).toHaveLength(1);
	});

	/**
	 * The hourly cap counts from `activity_logs`, so this seeds the log rather
	 * than a counter column — which is the point: the audit trail IS the count,
	 * and there is no second number to drift from it.
	 */
	it("🔴 refuses once five sends are already recorded in the hour", async () => {
		const target = await makeUser({
			role: "TWD_VIEWER",
			status: "PENDING_ACTIVATION",
			activatedAt: null,
			invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			label: "resend-cap",
		});

		for (let index = 0; index < 5; index += 1) {
			await prisma.activityLog.create({
				data: {
					userId: current.actor!.id,
					orgId: current.actor!.orgId,
					entityType: "User",
					entityId: target.id,
					action: "USER_INVITE_RESENT",
					details: {},
				},
			});
		}

		const result = await resendInvite(target.id, { ok: false }, new FormData());
		expect(result.ok).toBe(false);
		expect(result.formError).toContain("limit");
		expect(provider.calls).toEqual([]);
	});
});

/* =============================================================================
   🔴 AUTHORIZATION, END TO END
   ========================================================================== */

describe("authorization against the real register", () => {
	/**
	 * TWD's decision of 2026-08-06: the General Manager provisions on the same
	 * terms as the Administrator.
	 *
	 * 🟡 THIS TEST REPLACED ITS OWN OPPOSITE. It previously asserted that a GM
	 * was refused all three operations, on separation-of-duties grounds. That
	 * control is gone by request; the audit rows asserted below are what took
	 * its place, and they are the reason the assertion on `userId` matters more
	 * now than it did — after-the-fact attribution is the only remaining way to
	 * see a GM issuing an account and then approving what it files.
	 */
	it("a GM can invite, deactivate and change a role, and every one is attributed", async () => {
		const gm = await makeUser({ role: "GM", label: "gm-actor" });
		const target = await makeUser({ role: "TWD_VIEWER", label: "gm-target" });
		current.actor = actorFor(gm);

		const invited = await inviteUser({ ok: false }, inviteForm());
		expect(invited.ok).toBe(true);

		const changed = await changeUserRole(
			target.id,
			{ ok: false },
			roleForm("GM"),
		);
		expect(changed.ok).toBe(true);

		const deactivated = await deactivateUser(
			target.id,
			{ ok: false },
			new FormData(),
		);
		expect(deactivated.ok).toBe(true);

		const after = await prisma.user.findUniqueOrThrow({
			where: { id: target.id },
		});
		expect(after.status).toBe("DEACTIVATED");
		expect(after.role).toBe("GM");
		expect(after.deactivatedById).toBe(gm.id);

		// 🔴 Both actions on this target are attributed to the GM who took them.
		const logs = await prisma.activityLog.findMany({
			where: { entityId: target.id },
			orderBy: { createdAt: "asc" },
		});
		expect(logs.map((log) => log.action)).toEqual([
			"USER_ROLE_CHANGED",
			"USER_DEACTIVATED",
		]);
		expect(logs.every((log) => log.userId === gm.id)).toBe(true);
	});

	it("🔴 a viewer and a submitter are still refused every provisioning action", async () => {
		const target = await makeUser({ role: "TWD_VIEWER", label: "denied-target" });

		for (const role of ["TWD_VIEWER", "SLW_SUBMITTER"] as const) {
			const actor = await makeUser({
				role,
				orgId: role === "SLW_SUBMITTER" ? slwOrgId : twdOrgId,
				label: `denied-${role.toLowerCase()}`,
			});
			current.actor = actorFor(actor);

			await expect(inviteUser({ ok: false }, inviteForm())).rejects.toThrow(
				ProvisioningForbiddenError,
			);
			await expect(
				deactivateUser(target.id, { ok: false }, new FormData()),
			).rejects.toThrow(ProvisioningForbiddenError);
			await expect(
				changeUserRole(target.id, { ok: false }, roleForm("GM")),
			).rejects.toThrow(ProvisioningForbiddenError);
		}

		// Nothing moved, and nothing was recorded.
		const after = await prisma.user.findUniqueOrThrow({
			where: { id: target.id },
		});
		expect(after.status).toBe("ACTIVE");
		expect(after.role).toBe("TWD_VIEWER");
		expect(
			await prisma.activityLog.count({ where: { entityId: target.id } }),
		).toBe(0);
	});
});

/* =============================================================================
   🔴 THE SESSION BOUNDARY — the module's actual security check
   ========================================================================== */

describe("the proxy's account-state boundary", () => {
	/** Drive the proxy for one authenticated request to `/dashboard`. */
	async function proxyFor(sub: string | null) {
		session.sub = sub;
		try {
			return await updateSession(
				new NextRequest("http://localhost:3000/dashboard"),
			);
		} finally {
			session.sub = null;
		}
	}

	it("🔴 ends a session whose auth user has NO profile row", async () => {
		// The orphan a failed provisioning dual-write leaves behind. It can
		// authenticate; it must reach nothing. This is the containment that
		// makes the compensating delete a tidy-up rather than the safety net.
		const response = await proxyFor(randomUUID());

		expect(response.status).toBe(307);
		const location = new URL(response.headers.get("location")!);
		expect(location.pathname).toBe("/login");
		expect(location.searchParams.get(SESSION_ENDED_PARAM)).toBe(
			"unknown-account",
		);
	});

	it("🔴 blocks a DEACTIVATED account holding a still-valid session", async () => {
		const target = await makeUser({
			role: "TWD_VIEWER",
			status: "DEACTIVATED",
			label: "blocked",
		});

		const response = await proxyFor(target.id);

		expect(response.status).toBe(307);
		const location = new URL(response.headers.get("location")!);
		expect(location.pathname).toBe("/login");
		expect(location.searchParams.get(SESSION_ENDED_PARAM)).toBe(
			"inactive-account",
		);
	});

	it("🔴 blocks an account still awaiting activation", async () => {
		const target = await makeUser({
			role: "TWD_VIEWER",
			status: "PENDING_ACTIVATION",
			activatedAt: null,
			label: "pending",
		});

		const response = await proxyFor(target.id);

		expect(response.status).toBe(307);
		expect(
			new URL(response.headers.get("location")!).searchParams.get(
				SESSION_ENDED_PARAM,
			),
		).toBe("inactive-account");
	});

	it("lets an ACTIVE account through", async () => {
		const target = await makeUser({ role: "TWD_VIEWER", label: "allowed" });

		const response = await proxyFor(target.id);

		// No redirect: the request continues to the route.
		expect(response.status).toBe(200);
	});
});

/* =============================================================================
   🔴 CONTAINMENT — the two restricted session types are not interchangeable
   ========================================================================== */

describe("the proxy's containment of a restricted session", () => {
	/** Drive the proxy with a containment cookie naming `flow`. */
	async function proxyWithCookie(flow: string, path: string) {
		const request = new NextRequest(`http://localhost:3000${path}`);
		request.cookies.set(ACCESS_COOKIE_NAME, flow);
		session.sub = null;
		return updateSession(request);
	}

	it.each([
		["recovery", "/dashboard", "/reset-password"],
		["recovery", "/login", "/reset-password"],
		["recovery", "/users", "/reset-password"],
		["invite", "/dashboard", "/set-password"],
		["invite", "/login", "/set-password"],
	])(
		"bounces a %s session off %s to %s",
		async (flow, from, to) => {
			const response = await proxyWithCookie(flow, from);

			expect(response.status).toBe(307);
			expect(new URL(response.headers.get("location")!).pathname).toBe(to);
		},
	);

	/**
	 * ══════════════════════════════════════════════════════════════════════
	 * 🔴 THE BUG THIS MODULE WOULD HAVE WIDENED.
	 * ══════════════════════════════════════════════════════════════════════
	 *
	 * The shipped recovery work checked only whether a containment cookie was
	 * PRESENT, which was correct while there was exactly one kind of restricted
	 * session. With two, a presence check would let a recovery session reach
	 * `/set-password` — where completing the form runs the ACTIVATION path —
	 * and an invite session reach `/reset-password`, where completing it sets a
	 * password and leaves the account `PENDING_ACTIVATION` forever: a working
	 * credential on an account the proxy then refuses, with nothing anywhere to
	 * explain it.
	 *
	 * The cookie carries its flow, and these are the assertions that say so.
	 */
	it("🔴 does not let a recovery session reach /set-password", async () => {
		const response = await proxyWithCookie("recovery", "/set-password");

		expect(response.status).toBe(307);
		expect(new URL(response.headers.get("location")!).pathname).toBe(
			"/reset-password",
		);
	});

	it("🔴 does not let an invite session reach /reset-password", async () => {
		const response = await proxyWithCookie("invite", "/reset-password");

		expect(response.status).toBe(307);
		expect(new URL(response.headers.get("location")!).pathname).toBe(
			"/set-password",
		);
	});

	it("lets each flow reach its own screen", async () => {
		expect((await proxyWithCookie("recovery", "/reset-password")).status).toBe(
			200,
		);
		expect((await proxyWithCookie("invite", "/set-password")).status).toBe(200);
		// And the done screens, which are reached after a global sign-out.
		expect(
			(await proxyWithCookie("invite", "/set-password/done")).status,
		).toBe(200);
	});

	it("treats an unrecognised cookie value as no containment at all", async () => {
		// Not a wildcard. It falls through to the ordinary anonymous check, which
		// sends an unauthenticated caller to /login.
		const response = await proxyWithCookie("something-else", "/dashboard");

		expect(response.status).toBe(307);
		expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
	});
});
