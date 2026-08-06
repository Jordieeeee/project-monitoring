/**
 * The provisioning server actions, against a mocked Prisma and a fake provider.
 *
 * The live-database counterpart is `provisioning.integration.test.ts`, which
 * owns everything that is a property of Postgres — the last-admin guard's row
 * locks above all. What is here is what can be stated without a database, and
 * two of those things can ONLY be stated here, because they require making a
 * dependency fail on demand:
 *
 *   - the compensating `hardDelete` when the profile insert fails
 *   - the `RECONCILIATION_REQUIRED` audit row when that delete ALSO fails
 *
 * Against real Supabase those paths could only be reached by breaking Supabase.
 */

import type { UserRole, UserStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FakeProvisioningProvider } from "@/lib/user-provisioning/provider";

const TWD_ORG = { id: "org-twd", name: "Tanauan Water District", type: "TWD" as const };
const SLW_ORG = { id: "org-slw", name: "South Luzon Water", type: "SLW" as const };

type Row = {
	id: string;
	name: string;
	email: string;
	role: UserRole;
	status: UserStatus;
	orgId: string;
	activatedAt: Date | null;
	invitedAt: Date | null;
	org: { name: string; type: "TWD" | "SLW" };
};

function row(over: Partial<Row> & Pick<Row, "id" | "role">): Row {
	return {
		name: `Person ${over.id}`,
		email: `${over.id}@twd.test`,
		status: "ACTIVE",
		orgId: TWD_ORG.id,
		activatedAt: new Date("2026-01-01"),
		invitedAt: null,
		org: { name: TWD_ORG.name, type: "TWD" },
		...over,
	};
}

const world = {
	actor: {
		id: "actor-admin",
		orgId: TWD_ORG.id,
		role: "ADMIN" as UserRole,
		name: "Admin One",
		org: TWD_ORG,
	},
	/** Rows `loadTarget` / `findProfileByEmail` can return, keyed by id. */
	users: new Map<string, Row>(),
	/** Row `findProfileByEmail` returns for the preflight, if any. */
	existingByEmail: null as
		| { id: string; name: string; email: string; status: UserStatus; invitedAt: Date | null }
		| null,
	organizations: [TWD_ORG, SLW_ORG],
	/** Make the profile insert blow up, to reach the compensating path. */
	failUserCreate: null as Error | null,
	/** How many OTHER active admins the last-admin guard finds. */
	otherActiveAdmins: 3,
	/** Rows a resend's `FOR UPDATE` lock returns. */
	lockedRow: null as { id: string; invitedAt: Date | null; status: string } | null,
	recentInviteSends: 0,
	updateManyCount: 1,
};

const activityLogCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => ({}));
const userCreate = vi.fn(async (_args: unknown) => {
	if (world.failUserCreate) throw world.failUserCreate;
	return {};
});
const userUpdateMany = vi.fn(async (_args: unknown) => ({
	count: world.updateManyCount,
}));
const userUpdate = vi.fn(async (_args: unknown) => ({}));

/**
 * One raw-SQL handler for all three call sites, told apart by the SQL text —
 * the preflight lookup, the resend row lock, and the last-admin `FOR UPDATE`.
 */
const queryRaw = vi.fn(async (strings: TemplateStringsArray) => {
	const sql = strings.join(" ");
	if (sql.includes("lower(email)")) {
		return world.existingByEmail ? [world.existingByEmail] : [];
	}
	if (sql.includes("FOR UPDATE") && sql.includes("role = 'ADMIN'")) {
		return Array.from({ length: world.otherActiveAdmins }, (_, index) => ({
			id: `other-admin-${index}`,
		}));
	}
	if (sql.includes("FOR UPDATE")) {
		return world.lockedRow ? [world.lockedRow] : [];
	}
	return [];
});

const tx = {
	user: {
		create: (args: unknown) => userCreate(args),
		updateMany: (args: unknown) => userUpdateMany(args),
		update: (args: unknown) => userUpdate(args),
	},
	activityLog: {
		create: (args: { data: Record<string, unknown> }) => activityLogCreate(args),
		count: async () => world.recentInviteSends,
	},
	$queryRaw: (strings: TemplateStringsArray) => queryRaw(strings),
};

vi.mock("@/lib/prisma", () => ({
	prisma: {
		$transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
		$queryRaw: (strings: TemplateStringsArray) => queryRaw(strings),
		organization: {
			findUnique: async ({ where }: { where: { id: string } }) =>
				world.organizations.find((org) => org.id === where.id) ?? null,
		},
		user: {
			findUnique: async ({ where }: { where: { id: string } }) =>
				world.users.get(where.id) ?? null,
			create: (args: unknown) => userCreate(args),
			updateMany: (args: unknown) => userUpdateMany(args),
			update: (args: unknown) => userUpdate(args),
		},
		activityLog: {
			create: (args: { data: Record<string, unknown> }) => activityLogCreate(args),
			count: async () => world.recentInviteSends,
		},
	},
}));

vi.mock("@/lib/auth", () => ({
	getCurrentUser: async () => world.actor,
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
	headers: async () => ({
		get: (name: string) => (name === "x-forwarded-for" ? "203.0.113.9" : null),
	}),
}));

process.env.NEXT_PUBLIC_SITE_URL = "https://monitoring.tanauanwd.gov.ph";

const {
	changeUserRole,
	deactivateUser,
	inviteUser,
	reactivateUser,
	resendInvite,
} = await import("../actions");
const { setProvisioningProvider } = await import("../provider");
const { ProvisioningForbiddenError } = await import("../authz");

const provider = new FakeProvisioningProvider();
setProvisioningProvider(provider);

function inviteForm(over: Partial<Record<string, string>> = {}): FormData {
	const data = new FormData();
	data.set("name", "Maria Santos");
	data.set("email", "Maria.Santos@Tanauanwd.gov.ph");
	data.set("role", "TWD_VIEWER");
	data.set("orgId", TWD_ORG.id);
	for (const [key, value] of Object.entries(over)) {
		if (value === undefined) data.delete(key);
		else data.set(key, value);
	}
	return data;
}

function roleForm(role: string): FormData {
	const data = new FormData();
	data.set("role", role);
	return data;
}

beforeEach(() => {
	vi.clearAllMocks();
	provider.reset();
	world.actor = {
		id: "actor-admin",
		orgId: TWD_ORG.id,
		role: "ADMIN",
		name: "Admin One",
		org: TWD_ORG,
	};
	world.users = new Map([
		["target-viewer", row({ id: "target-viewer", role: "TWD_VIEWER" })],
		["target-gm", row({ id: "target-gm", role: "GM" })],
		["target-admin", row({ id: "target-admin", role: "ADMIN" })],
		[
			"target-invited",
			row({
				id: "target-invited",
				role: "TWD_VIEWER",
				status: "PENDING_ACTIVATION",
				activatedAt: null,
				invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			}),
		],
		[
			"target-off",
			row({ id: "target-off", role: "TWD_VIEWER", status: "DEACTIVATED" }),
		],
		[
			"target-slw",
			row({
				id: "target-slw",
				role: "SLW_SUBMITTER",
				orgId: SLW_ORG.id,
				org: { name: SLW_ORG.name, type: "SLW" },
			}),
		],
	]);
	world.existingByEmail = null;
	world.failUserCreate = null;
	world.otherActiveAdmins = 3;
	world.lockedRow = null;
	world.recentInviteSends = 0;
	world.updateManyCount = 1;
});

/* =============================================================================
   🔴 AUTHORIZATION
   ========================================================================== */

describe("authorization", () => {
	/**
	 * Since TWD's decision of 2026-08-06 the GM provisions on the same terms as
	 * ADMIN, so it is no longer one of these. The negative cases are driven by
	 * the two roles the matrix still grants nothing to.
	 */
	const NON_PROVISIONERS: UserRole[] = ["TWD_VIEWER", "SLW_SUBMITTER"];
	const PROVISIONERS: UserRole[] = ["ADMIN", "GM"];

	it.each(NON_PROVISIONERS)(
		"🔴 %s cannot invite — and is refused with a 403-equivalent, not a validation error",
		async (role) => {
			world.actor = { ...world.actor, role };

			// A THROW, not `{ ok: false, fieldErrors }`. §6.1: "reject anything
			// else with a 403-equivalent, not a validation error." A field error
			// would tell a GM to adjust and retry something that is never going
			// to be permitted.
			await expect(inviteUser({ ok: false }, inviteForm())).rejects.toThrow(
				ProvisioningForbiddenError,
			);
			expect(provider.calls).toEqual([]);
			expect(activityLogCreate).not.toHaveBeenCalled();
		},
	);

	it.each(NON_PROVISIONERS)(
		"🔴 %s cannot deactivate, reactivate, resend or change a role",
		async (role) => {
			world.actor = { ...world.actor, role };

			for (const call of [
				() => deactivateUser("target-viewer", { ok: false }, new FormData()),
				() => reactivateUser("target-off", { ok: false }, new FormData()),
				() => resendInvite("target-invited", { ok: false }, new FormData()),
				() => changeUserRole("target-viewer", { ok: false }, roleForm("GM")),
			]) {
				await expect(call()).rejects.toThrow(ProvisioningForbiddenError);
			}
			expect(provider.calls).toEqual([]);
		},
	);

	/**
	 * 🔴 THE FORGED REQUEST. A server action is reachable by direct POST
	 * (CLAUDE.md §5), so "the dialog never offered that role" is not a check.
	 */
	it("🔴 refuses a role the actor's matrix entry does not contain, even though the form carries it", async () => {
		world.actor = { ...world.actor, role: "TWD_VIEWER" };

		await expect(
			inviteUser({ ok: false }, inviteForm({ role: "ADMIN" })),
		).rejects.toThrow(ProvisioningForbiddenError);
	});

	/**
	 * TWD's decision of 2026-08-06, asserted end to end rather than only against
	 * the matrix: a GM invites, deactivates, reactivates and changes roles on
	 * exactly the same terms as an administrator.
	 *
	 * 🟡 THIS REPLACED A TEST ASSERTING THE OPPOSITE. The separation of duties it
	 * used to protect — the approving authority cannot also mint the account
	 * that files what it approves — is gone by request, and the audit trail is
	 * what remains. See `ROLE_ASSIGNMENT_MATRIX`.
	 */
	it.each(PROVISIONERS)("lets a %s perform every provisioning action", async (role) => {
		world.actor = { ...world.actor, role };

		expect((await inviteUser({ ok: false }, inviteForm())).ok).toBe(true);
		expect(
			(await deactivateUser("target-viewer", { ok: false }, new FormData())).ok,
		).toBe(true);
		expect(
			(await reactivateUser("target-off", { ok: false }, new FormData())).ok,
		).toBe(true);
		expect(
			(await changeUserRole("target-viewer", { ok: false }, roleForm("GM"))).ok,
		).toBe(true);
	});

	it.each(PROVISIONERS)(
		"lets a %s issue an account in the other organisation",
		async (role) => {
			// Derived from the matrix rather than from a hand-kept cross-org list:
			// both roles can assign SLW_SUBMITTER, so both reach SLW.
			world.actor = { ...world.actor, role };

			const result = await inviteUser(
				{ ok: false },
				inviteForm({ role: "SLW_SUBMITTER", orgId: SLW_ORG.id }),
			);

			expect(result.ok).toBe(true);
		},
	);

	it("🔴 refuses every self-modification", async () => {
		for (const call of [
			() => deactivateUser(world.actor.id, { ok: false }, new FormData()),
			() => reactivateUser(world.actor.id, { ok: false }, new FormData()),
			() => resendInvite(world.actor.id, { ok: false }, new FormData()),
			() => changeUserRole(world.actor.id, { ok: false }, roleForm("GM")),
		]) {
			await expect(call()).rejects.toThrow(ProvisioningForbiddenError);
		}
	});

	it("lets an ADMIN provision across the organisation boundary", async () => {
		// TWD's administrator must be able to issue South Luzon Water's
		// submitter accounts — that is the onboarding path this module exists
		// for, and `assertSameOrg` alone would forbid it.
		const result = await inviteUser(
			{ ok: false },
			inviteForm({ role: "SLW_SUBMITTER", orgId: SLW_ORG.id }),
		);

		expect(result.ok).toBe(true);
		expect(provider.callsOfType("invite")).toHaveLength(1);
	});
});

/* =============================================================================
   VALIDATION AND THE ROLE/ORG PAIRING
   ========================================================================== */

describe("validation", () => {
	it("returns field errors rather than throwing for a bad address", async () => {
		const result = await inviteUser({ ok: false }, inviteForm({ email: "nope" }));

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.email).toBeTruthy();
		expect(provider.calls).toEqual([]);
	});

	it("normalises the address before anything else sees it", async () => {
		await inviteUser({ ok: false }, inviteForm());

		// Typed with capitals; GoTrue lowercases on the way in, and the database
		// carries a unique index on lower(email). One form, everywhere.
		expect(provider.callsOfType("invite")[0].email).toBe(
			"maria.santos@tanauanwd.gov.ph",
		);
	});

	it("🔴 refuses a role that does not belong in the chosen organisation", async () => {
		// A General Manager inside South Luzon Water would be an approver sitting
		// in the organisation being approved.
		const result = await inviteUser(
			{ ok: false },
			inviteForm({ role: "GM", orgId: SLW_ORG.id }),
		);

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.orgId).toBeTruthy();
		expect(provider.calls).toEqual([]);
	});
});

/* =============================================================================
   🔴 PREFLIGHT — four collisions, four different next steps
   ========================================================================== */

describe("inviting an address that already exists", () => {
	it.each([
		["PENDING_ACTIVATION", "already_invited"],
		["ACTIVE", "already_active"],
		["DEACTIVATED", "deactivated"],
	] as const)(
		"returns a distinct %s result rather than one generic failure",
		async (status, kind) => {
			world.existingByEmail = {
				id: "existing-1",
				name: "Existing Person",
				email: "maria.santos@tanauanwd.gov.ph",
				status,
				invitedAt: new Date("2026-08-03"),
			};

			const result = await inviteUser({ ok: false }, inviteForm());

			expect(result.ok).toBe(false);
			expect(result.conflict?.kind).toBe(kind);
			// Nothing was sent — the address already belongs to somebody.
			expect(provider.calls).toEqual([]);
		},
	);

	/**
	 * 🔴 The auth-side orphan. An `auth.users` row can exist with no profile row
	 * — left by an earlier partial failure, or created by hand in the dashboard,
	 * which is how all three current accounts were made. The preflight reads OUR
	 * table and cannot see it, so it surfaces from the provider.
	 */
	it("🔴 handles an address Supabase knows and this system does not", async () => {
		provider.failInviteWith = new (
			await import("@/lib/user-provisioning/provider")
		).ProvisioningProviderError(
			"already_registered",
			"A user with this email address has already been registered",
		);

		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(false);
		expect(result.conflict?.kind).toBe("auth_orphan");
		// 🔴 And Supabase's own wording never reaches the screen.
		expect(JSON.stringify(result)).not.toContain("already been registered");
	});

	it("does not leave the raw provider error on screen for any other failure", async () => {
		provider.failInviteWith = new Error("connect ECONNREFUSED 10.0.0.1:443");

		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toBeTruthy();
		expect(result.formError).not.toContain("ECONNREFUSED");
	});
});

/* =============================================================================
   🔴 THE DUAL WRITE
   ========================================================================== */

describe("the dual write across Supabase and Postgres", () => {
	it("creates the auth user FIRST, then the profile row, keyed on its id", async () => {
		provider.nextAuthUserIds = ["aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"];

		await inviteUser({ ok: false }, inviteForm());

		expect(provider.callsOfType("invite")).toHaveLength(1);
		expect(userCreate).toHaveBeenCalledTimes(1);

		// The profile row's primary key IS the auth user id. A profile row
		// pointing at a nonexistent auth user — the failure the ordering exists
		// to make impossible — would be a person who appears in the register,
		// can hold a role, and can never sign in.
		const created = userCreate.mock.calls[0][0] as {
			data: { id: string; status: string; invitedById: string };
		};
		expect(created.data.id).toBe("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
		expect(created.data.status).toBe("PENDING_ACTIVATION");
		expect(created.data.invitedById).toBe("actor-admin");
	});

	it("points the invitation at /set-password, not /reset-password", async () => {
		await inviteUser({ ok: false }, inviteForm());

		expect(provider.callsOfType("invite")[0].redirectTo).toBe(
			"https://monitoring.tanauanwd.gov.ph/set-password",
		);
	});

	it("🔴 compensates with a hard delete when the profile insert fails", async () => {
		world.failUserCreate = new Error("unique constraint violated");
		provider.nextAuthUserIds = ["99999999-8888-7777-6666-555555555555"];

		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(false);
		const deletes = provider.callsOfType("hardDelete");
		expect(deletes).toHaveLength(1);
		// It deletes the auth user it just created, and no other.
		expect(deletes[0].authUserId).toBe("99999999-8888-7777-6666-555555555555");
		expect(result.formError).toContain("Nothing was left behind");
	});

	/**
	 * 🔴 BOTH SIDES FAILED. This is the state that must never be silent: an auth
	 * account exists that this system has no row for and could not remove.
	 */
	it("🔴 records RECONCILIATION_REQUIRED with the orphaned UUID when the delete also fails", async () => {
		world.failUserCreate = new Error("insert failed");
		provider.failHardDeleteWith = new Error("supabase unreachable");
		provider.nextAuthUserIds = ["11111111-2222-3333-4444-555555555555"];

		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(false);

		const reconciliation = activityLogCreate.mock.calls
			.map((call) => call[0].data as Record<string, unknown>)
			.find((data) => data.action === "RECONCILIATION_REQUIRED");

		expect(reconciliation).toBeTruthy();
		expect(reconciliation!.entityType).toBe("User");
		expect(reconciliation!.entityId).toBe("11111111-2222-3333-4444-555555555555");
		expect(JSON.stringify(reconciliation!.details)).toContain(
			"11111111-2222-3333-4444-555555555555",
		);

		// 🔴 And the administrator is told the UUID on screen. An operator who
		// never reads the activity log still has to be able to act on this.
		expect(result.formError).toContain("11111111-2222-3333-4444-555555555555");
	});
});

/* =============================================================================
   DEACTIVATION
   ========================================================================== */

describe("deactivation", () => {
	it("bans and revokes, in that order, and never deletes", async () => {
		const result = await deactivateUser(
			"target-viewer",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(true);
		expect(provider.calls.map((call) => call.type)).toEqual([
			"setBanned",
			// 🔴 Revocation is not optional: a ban stops the next refresh, but the
			// access token already issued stays valid until it expires.
			"revokeSessions",
		]);
		expect(provider.callsOfType("hardDelete")).toEqual([]);
	});

	it("writes exactly one audit row, naming the target and the actor", async () => {
		await deactivateUser("target-viewer", { ok: false }, new FormData());

		expect(activityLogCreate).toHaveBeenCalledTimes(1);
		const data = activityLogCreate.mock.calls[0][0].data;
		expect(data.action).toBe("USER_DEACTIVATED");
		expect(data.entityType).toBe("User");
		expect(data.entityId).toBe("target-viewer");
		expect(data.userId).toBe("actor-admin");
		expect(data.ipAddress).toBe("203.0.113.9");
	});

	/**
	 * 🔴 THE LAST-ADMIN GUARD, in its non-concurrent form. The racing version
	 * needs real row locks and lives in the integration suite.
	 */
	it("🔴 refuses to deactivate the only active administrator", async () => {
		world.otherActiveAdmins = 0;

		const result = await deactivateUser(
			"target-admin",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("only active administrator");
		// Nothing happened at Supabase either — the transaction rolled back
		// before the provider was ever reached.
		expect(provider.calls).toEqual([]);
	});

	it("allows it when another active administrator remains", async () => {
		world.otherActiveAdmins = 1;

		const result = await deactivateUser(
			"target-admin",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(true);
	});

	it("still locks the account out when the Supabase half fails", async () => {
		provider.failSetBannedWith = new Error("supabase down");

		const result = await deactivateUser(
			"target-viewer",
			{ ok: false },
			new FormData(),
		);

		// The profile row is the enforcement — the proxy reads `status` on every
		// authenticated request — so the deactivation is NOT rolled back. Rolling
		// it back would re-admit somebody TWD just removed in order to keep two
		// systems tidy.
		expect(result.ok).toBe(true);
		expect(result.message).toContain("Supabase");
	});

	it("refuses an account that is already deactivated", async () => {
		const result = await deactivateUser("target-off", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already deactivated");
	});
});

/* =============================================================================
   REACTIVATION
   ========================================================================== */

describe("reactivation", () => {
	it("lifts the ban and restores an activated account to ACTIVE", async () => {
		const result = await reactivateUser("target-off", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		expect(provider.callsOfType("setBanned")).toEqual([
			{ type: "setBanned", authUserId: "target-off", banned: false },
		]);
		const update = userUpdateMany.mock.calls[0][0] as {
			data: { status: string };
		};
		expect(update.data.status).toBe("ACTIVE");
	});

	/**
	 * 🔴 Somebody invited and switched off before they ever set a password has
	 * no password to come back to. Marking them ACTIVE would put an account in
	 * the register that looks usable, cannot be signed into, and has no
	 * outstanding invitation to explain why.
	 */
	it("🔴 restores a never-activated account as an outstanding invitation", async () => {
		world.users.set(
			"target-off",
			row({
				id: "target-off",
				role: "TWD_VIEWER",
				status: "DEACTIVATED",
				activatedAt: null,
			}),
		);

		const result = await reactivateUser("target-off", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		const update = userUpdateMany.mock.calls[0][0] as {
			data: { status: string };
		};
		expect(update.data.status).toBe("PENDING_ACTIVATION");
		expect(result.message).toContain("still need");
	});
});

/* =============================================================================
   ROLE CHANGE
   ========================================================================== */

describe("role change", () => {
	it("🔴 records both the previous and the new role", async () => {
		await changeUserRole("target-viewer", { ok: false }, roleForm("GM"));

		const data = activityLogCreate.mock.calls[0][0].data as {
			action: string;
			details: { role: { from: string; to: string } };
		};
		expect(data.action).toBe("USER_ROLE_CHANGED");
		// "Changed to GM" without the previous value is unauditable — the
		// question an auditor asks is what this person could do BEFORE.
		expect(data.details.role).toEqual({ from: "TWD_VIEWER", to: "GM" });
	});

	it("🔴 refuses to demote the only active administrator", async () => {
		world.otherActiveAdmins = 0;

		const result = await changeUserRole(
			"target-admin",
			{ ok: false },
			roleForm("TWD_VIEWER"),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("only active administrator");
		expect(activityLogCreate).not.toHaveBeenCalled();
	});

	it("refuses a role that would move somebody between organisations", async () => {
		const result = await changeUserRole("target-slw", { ok: false }, roleForm("GM"));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("do not move between organisations");
	});

	it("refuses a no-op", async () => {
		const result = await changeUserRole(
			"target-viewer",
			{ ok: false },
			roleForm("TWD_VIEWER"),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already");
	});
});

/* =============================================================================
   🔴 RESEND THROTTLE
   ========================================================================== */

describe("resending an invitation", () => {
	it("sends, records, and points at /set-password", async () => {
		world.lockedRow = {
			id: "target-invited",
			invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			status: "PENDING_ACTIVATION",
		};

		const result = await resendInvite(
			"target-invited",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(true);
		expect(provider.callsOfType("resendInvite")[0].redirectTo).toBe(
			"https://monitoring.tanauanwd.gov.ph/set-password",
		);
		expect(activityLogCreate.mock.calls[0][0].data.action).toBe(
			"USER_INVITE_RESENT",
		);
	});

	/**
	 * 🔴 The cooldown protects a PROJECT-level Supabase quota that password
	 * recovery shares. A double-click here can be the reason the General
	 * Manager's reset link never arrives.
	 */
	it("🔴 refuses a resend inside the 60-second cooldown, with a countdown", async () => {
		world.lockedRow = {
			id: "target-invited",
			invitedAt: new Date(Date.now() - 5000),
			status: "PENDING_ACTIVATION",
		};

		const result = await resendInvite(
			"target-invited",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toMatch(/Wait \d+ seconds?/);
		expect(provider.calls).toEqual([]);
	});

	it("🔴 refuses once five invitations have gone out in the hour", async () => {
		world.lockedRow = {
			id: "target-invited",
			invitedAt: new Date(Date.now() - 30 * 60 * 1000),
			status: "PENDING_ACTIVATION",
		};
		world.recentInviteSends = 5;

		const result = await resendInvite(
			"target-invited",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("limit");
		expect(provider.calls).toEqual([]);
	});

	it("refuses an account that is not waiting on an invitation", async () => {
		const result = await resendInvite(
			"target-viewer",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(false);
		expect(provider.calls).toEqual([]);
	});

	it("does not retry automatically when the send fails", async () => {
		world.lockedRow = {
			id: "target-invited",
			invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			status: "PENDING_ACTIVATION",
		};
		provider.failResendWith = new Error("smtp refused");

		const result = await resendInvite(
			"target-invited",
			{ ok: false },
			new FormData(),
		);

		expect(result.ok).toBe(false);
		// Exactly one attempt. §6.6 forbids automatic retries — a retry loop
		// against a failing mailer is how the quota disappears.
		expect(provider.callsOfType("resendInvite")).toHaveLength(1);
		expect(result.formError).toContain("hourly limit");
	});
});

/* =============================================================================
   AUDIT
   ========================================================================== */

describe("audit", () => {
	it("writes exactly one correctly shaped row per mutating action", async () => {
		const cases: Array<[string, () => Promise<unknown>, string]> = [
			["invite", () => inviteUser({ ok: false }, inviteForm()), "USER_INVITED"],
			[
				"deactivate",
				() => deactivateUser("target-viewer", { ok: false }, new FormData()),
				"USER_DEACTIVATED",
			],
			[
				"reactivate",
				() => reactivateUser("target-off", { ok: false }, new FormData()),
				"USER_REACTIVATED",
			],
			[
				"role change",
				() => changeUserRole("target-viewer", { ok: false }, roleForm("GM")),
				"USER_ROLE_CHANGED",
			],
		];

		for (const [label, run, action] of cases) {
			activityLogCreate.mockClear();
			await run();

			expect(activityLogCreate, label).toHaveBeenCalledTimes(1);
			const data = activityLogCreate.mock.calls[0][0].data;
			expect(data.action, label).toBe(action);
			// The actor is the person who did it; the entity is the person it was
			// done to. Getting those the wrong way round makes the log unusable.
			expect(data.userId, label).toBe("actor-admin");
			expect(data.orgId, label).toBe(TWD_ORG.id);
			expect(data.entityType, label).toBe("User");
			expect(data.entityId, label).toBeTruthy();
		}
	});

	it("never records a password or a secret", async () => {
		await inviteUser({ ok: false }, inviteForm());

		const serialised = JSON.stringify(activityLogCreate.mock.calls);
		expect(serialised.toLowerCase()).not.toContain("password");
		expect(serialised).not.toContain("SUPABASE");
	});
});
