/**
 * The provisioning server actions, against a mocked Prisma.
 *
 * Everything that is a property of Postgres — the last-admin guard's row locks,
 * a code redeemed exactly once, sessions really deleted — is proved against a
 * real database in `lib/server/auth/__tests__/local-auth.integration.test.ts`.
 * What is here is what can be stated without one: who may do what, which
 * answer each collision gets, what each action writes, and in which
 * transaction.
 */

import type { UserRole, UserStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
	/** Rows `loadTarget` can return, keyed by id. */
	users: new Map<string, Row>(),
	/** Row `findProfileByEmail` returns for the preflight, if any. */
	existingByEmail: null as
		| { id: string; name: string; email: string; status: UserStatus; invitedAt: Date | null }
		| null,
	organizations: [TWD_ORG, SLW_ORG],
	/** Make the profile insert blow up. */
	failUserCreate: null as Error | null,
	/** How many OTHER active admins the last-admin guard finds. */
	otherActiveAdmins: 3,
	/** Row the code issue's `FOR UPDATE` lock returns. */
	lockedRow: null as { id: string; status: string } | null,
	/** Codes of the requested purpose issued for the account in the past hour. */
	recentCodes: 0,
	/** When the newest code of that purpose was issued, if ever. */
	latestCodeAt: null as Date | null,
	updateManyCount: 1,
	sessionsEnded: 2,
};

/** Everything that happened inside or outside a transaction, in order. */
const events: string[] = [];

const activityLogCreate = vi.fn(async (_args: { data: Record<string, unknown> }) => {
	events.push("audit");
	return {};
});
const userCreate = vi.fn(async (_args: unknown) => {
	if (world.failUserCreate) throw world.failUserCreate;
	events.push("user.create");
	return {};
});
const userUpdateMany = vi.fn(async (_args: unknown) => {
	events.push("user.updateMany");
	return { count: world.updateManyCount };
});
const userUpdate = vi.fn(async (_args: unknown) => ({}));

const { issueAccountCode, revokeAccountCodes, deleteUserSessions } = vi.hoisted(() => ({
	issueAccountCode: vi.fn(),
	revokeAccountCodes: vi.fn(),
	deleteUserSessions: vi.fn(),
}));

vi.mock("@/lib/server/auth/account-codes", () => ({ issueAccountCode, revokeAccountCodes }));
vi.mock("@/lib/server/auth/session", () => ({ deleteUserSessions }));

/**
 * One raw-SQL handler for all three call sites, told apart by the SQL text —
 * the preflight lookup, the code issue's row lock, and the last-admin lock.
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

let inTransaction = false;

const tx = {
	user: {
		create: (args: unknown) => userCreate(args),
		updateMany: (args: unknown) => userUpdateMany(args),
		update: (args: unknown) => userUpdate(args),
	},
	activityLog: {
		create: (args: { data: Record<string, unknown> }) => activityLogCreate(args),
	},
	accountCode: {
		count: async () => world.recentCodes,
		findFirst: async () => (world.latestCodeAt ? { createdAt: world.latestCodeAt } : null),
	},
	$queryRaw: (strings: TemplateStringsArray) => queryRaw(strings),
};

vi.mock("@/lib/prisma", () => ({
	prisma: {
		$transaction: async (fn: (client: typeof tx) => Promise<unknown>) => {
			inTransaction = true;
			try {
				return await fn(tx);
			} finally {
				inTransaction = false;
			}
		},
		$queryRaw: (strings: TemplateStringsArray) => queryRaw(strings),
		organization: {
			findUnique: async ({ where }: { where: { id: string } }) =>
				world.organizations.find((org) => org.id === where.id) ?? null,
		},
		user: {
			findUnique: async ({ where }: { where: { id: string } }) =>
				world.users.get(where.id) ?? null,
		},
		activityLog: {
			findFirst: vi.fn(async () => null),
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

const {
	changeUserRole,
	deactivateUser,
	inviteUser,
	issueResetCode,
	issueSetupCode,
	reactivateUser,
} = await import("../actions");
const { ProvisioningForbiddenError } = await import("../authz");

const CODE = "ABCD-EFGH-JKMN-PQRS-TVWX";
const EXPIRES = new Date("2026-10-22T00:00:00.000Z");

function inviteForm(over: Partial<Record<string, string>> = {}): FormData {
	const data = new FormData();
	data.set("name", "Maria Santos");
	data.set("email", "Maria.Santos@Tanauanwd.gov.ph");
	data.set("role", "GM");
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
	events.length = 0;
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
				role: "ADMIN",
				status: "PENDING_ACTIVATION",
				activatedAt: null,
				invitedAt: new Date(Date.now() - 10 * 60 * 1000),
			}),
		],
		["target-off", row({ id: "target-off", role: "GM", status: "DEACTIVATED" })],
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
	world.recentCodes = 0;
	world.latestCodeAt = null;
	world.updateManyCount = 1;
	world.sessionsEnded = 2;

	issueAccountCode.mockImplementation(async (_client: unknown, input: { purpose: "INVITE" | "RESET" }) => {
		events.push(inTransaction ? "code (in tx)" : "code (outside tx)");
		return {
			id: "code-1",
			purpose: input.purpose,
			code: CODE,
			link: `https://monitoring.tanauanwd.gov.ph/${input.purpose === "INVITE" ? "set-password" : "reset-password"}?code=${CODE}`,
			expiresAt: EXPIRES,
		};
	});
	revokeAccountCodes.mockImplementation(async () => {
		events.push(inTransaction ? "revoke codes (in tx)" : "revoke codes (outside tx)");
		return 1;
	});
	deleteUserSessions.mockImplementation(async () => {
		events.push(inTransaction ? "end sessions (in tx)" : "end sessions (outside tx)");
		return world.sessionsEnded;
	});
});

/* =============================================================================
   🔴 AUTHORIZATION
   ========================================================================== */

describe("authorization", () => {
	/**
	 * Since TWD's decision of 2026-08-06 the GM provisions on the same terms as
	 * ADMIN. The negative cases are driven by the two roles the matrix still
	 * grants nothing to.
	 */
	const NON_PROVISIONERS: UserRole[] = ["TWD_VIEWER", "SLW_SUBMITTER"];
	const PROVISIONERS: UserRole[] = ["ADMIN", "GM"];

	it.each(NON_PROVISIONERS)(
		"🔴 %s cannot invite — and is refused with a 403-equivalent, not a validation error",
		async (role) => {
			world.actor = { ...world.actor, role };

			// A THROW, not `{ ok: false, fieldErrors }`: a field error would tell
			// the caller to adjust and retry something never going to be permitted.
			await expect(inviteUser({ ok: false }, inviteForm())).rejects.toThrow(ProvisioningForbiddenError);
			expect(issueAccountCode).not.toHaveBeenCalled();
			expect(activityLogCreate).not.toHaveBeenCalled();
		},
	);

	it.each(NON_PROVISIONERS)(
		"🔴 %s cannot deactivate, reactivate, issue a code or change a role",
		async (role) => {
			world.actor = { ...world.actor, role };

			for (const call of [
				() => deactivateUser("target-viewer", { ok: false }, new FormData()),
				() => reactivateUser("target-off", { ok: false }, new FormData()),
				() => issueSetupCode("target-invited", { ok: false }, new FormData()),
				() => issueResetCode("target-gm", { ok: false }, new FormData()),
				() => changeUserRole("target-viewer", { ok: false }, roleForm("GM")),
			]) {
				await expect(call()).rejects.toThrow(ProvisioningForbiddenError);
			}
			expect(issueAccountCode).not.toHaveBeenCalled();
			expect(deleteUserSessions).not.toHaveBeenCalled();
		},
	);

	/**
	 * 🔴 THE FORGED REQUEST. A server action is reachable by direct POST, so
	 * "the dialog never offered that role" is not a check.
	 */
	it("🔴 refuses a role the actor's matrix entry does not contain, even though the form carries it", async () => {
		world.actor = { ...world.actor, role: "TWD_VIEWER" };

		await expect(inviteUser({ ok: false }, inviteForm({ role: "ADMIN" }))).rejects.toThrow(
			ProvisioningForbiddenError,
		);
	});

	it.each(PROVISIONERS)("lets a %s perform every provisioning action", async (role) => {
		world.actor = { ...world.actor, role };

		expect((await inviteUser({ ok: false }, inviteForm())).ok).toBe(true);
		expect((await deactivateUser("target-viewer", { ok: false }, new FormData())).ok).toBe(true);
		expect((await reactivateUser("target-off", { ok: false }, new FormData())).ok).toBe(true);
		expect((await changeUserRole("target-viewer", { ok: false }, roleForm("GM"))).ok).toBe(true);

		world.lockedRow = { id: "target-invited", status: "PENDING_ACTIVATION" };
		expect((await issueSetupCode("target-invited", { ok: false }, new FormData())).ok).toBe(true);
		world.lockedRow = { id: "target-gm", status: "ACTIVE" };
		expect((await issueResetCode("target-gm", { ok: false }, new FormData())).ok).toBe(true);
	});

	it.each(PROVISIONERS)("refuses a %s issuing an account in the retired SLW organisation", async (role) => {
		world.actor = { ...world.actor, role };

		await expect(
			inviteUser({ ok: false }, inviteForm({ role: "SLW_SUBMITTER", orgId: SLW_ORG.id })),
		).rejects.toThrow(ProvisioningForbiddenError);
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("🔴 refuses every self-modification", async () => {
		// A reset code for yourself would skip "Change password", which proves
		// the current password first.
		for (const call of [
			() => deactivateUser(world.actor.id, { ok: false }, new FormData()),
			() => reactivateUser(world.actor.id, { ok: false }, new FormData()),
			() => issueSetupCode(world.actor.id, { ok: false }, new FormData()),
			() => issueResetCode(world.actor.id, { ok: false }, new FormData()),
			() => changeUserRole(world.actor.id, { ok: false }, roleForm("GM")),
		]) {
			await expect(call()).rejects.toThrow(ProvisioningForbiddenError);
		}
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
		expect(userCreate).not.toHaveBeenCalled();
	});

	it("normalises the address before anything else sees it", async () => {
		await inviteUser({ ok: false }, inviteForm());

		// Typed with capitals; the database carries a unique index on lower(email)
		// and sign-in looks the address up in that same form.
		const created = userCreate.mock.calls[0][0] as { data: { email: string } };
		expect(created.data.email).toBe("maria.santos@tanauanwd.gov.ph");
	});

	it("🔴 refuses a role that does not belong in the chosen organisation", async () => {
		const result = await inviteUser({ ok: false }, inviteForm({ role: "GM", orgId: SLW_ORG.id }));

		expect(result.ok).toBe(false);
		expect(result.fieldErrors?.orgId).toBeTruthy();
		expect(userCreate).not.toHaveBeenCalled();
	});
});

/* =============================================================================
   🔴 PREFLIGHT — three collisions, three different next steps
   ========================================================================== */

describe("inviting an address that already exists", () => {
	it.each([
		["PENDING_ACTIVATION", "already_invited"],
		["ACTIVE", "already_active"],
		["DEACTIVATED", "deactivated"],
	] as const)("returns a distinct %s result rather than one generic failure", async (status, kind) => {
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
		// Nothing was created and no code exists — the address already belongs to somebody.
		expect(userCreate).not.toHaveBeenCalled();
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("turns a duplicate that raced the preflight into a sentence, not a crash", async () => {
		const { Prisma } = await import("@prisma/client");
		world.failUserCreate = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
			code: "P2002",
			clientVersion: "7.9.1",
		});

		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("another window");
		expect(activityLogCreate).not.toHaveBeenCalled();
	});

	it("lets any other database failure propagate rather than dressing it up", async () => {
		world.failUserCreate = new Error("connect ECONNREFUSED 127.0.0.1:5432");

		await expect(inviteUser({ ok: false }, inviteForm())).rejects.toThrow("ECONNREFUSED");
	});
});

/* =============================================================================
   🔴 INVITING — one transaction, one code
   ========================================================================== */

describe("inviting", () => {
	it("🔴 creates the account, its setup code and the audit row in one transaction", async () => {
		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.ok).toBe(true);
		expect(events).toEqual(["user.create", "code (in tx)", "audit"]);

		const created = userCreate.mock.calls[0][0] as {
			data: { id: string; status: string; invitedById: string };
		};
		expect(created.data.status).toBe("PENDING_ACTIVATION");
		expect(created.data.invitedById).toBe("actor-admin");
		expect(issueAccountCode).toHaveBeenCalledWith(tx, {
			userId: created.data.id,
			purpose: "INVITE",
			issuedById: "actor-admin",
		});
	});

	it("returns the code once, with whom it is for and when it stops working", async () => {
		const result = await inviteUser({ ok: false }, inviteForm());

		expect(result.issuedCode).toEqual({
			purpose: "INVITE",
			code: CODE,
			link: `https://monitoring.tanauanwd.gov.ph/set-password?code=${CODE}`,
			expiresAt: EXPIRES.toISOString(),
			name: "Maria Santos",
			email: "maria.santos@tanauanwd.gov.ph",
		});
	});
});

/* =============================================================================
   🔴 ONE-TIME CODES FOR EXISTING ACCOUNTS
   ========================================================================== */

describe("issuing a setup or reset code", () => {
	it("issues a new setup code for an invited account, under a row lock", async () => {
		world.lockedRow = { id: "target-invited", status: "PENDING_ACTIVATION" };

		const result = await issueSetupCode("target-invited", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		expect(result.issuedCode?.purpose).toBe("INVITE");
		expect(result.message).toContain("earlier code no longer works");
		expect(events).toEqual(["code (in tx)", "audit"]);
		expect(activityLogCreate.mock.calls[0][0].data.action).toBe("USER_SETUP_CODE_ISSUED");
		const lockSql = queryRaw.mock.calls.map(([strings]) => strings.join(" ")).find((sql) => sql.includes("FOR UPDATE"));
		expect(lockSql).toMatch(/FROM users WHERE id = .* FOR UPDATE/);
	});

	it("🔴 issues a reset code without touching the password or ending any session", async () => {
		world.lockedRow = { id: "target-gm", status: "ACTIVE" };

		const result = await issueResetCode("target-gm", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		expect(result.issuedCode?.purpose).toBe("RESET");
		expect(result.issuedCode?.link).toContain("/reset-password?code=");
		expect(activityLogCreate.mock.calls[0][0].data.action).toBe("PASSWORD_RESET_CODE_ISSUED");
		// Issuing a code proves nothing about who asked for it, so it changes
		// nothing until the code is actually used.
		expect(deleteUserSessions).not.toHaveBeenCalled();
		expect(userUpdateMany).not.toHaveBeenCalled();
	});

	it.each([
		["setup", "target-gm", () => issueSetupCode("target-gm", { ok: false }, new FormData())],
		["reset", "target-invited", () => issueResetCode("target-invited", { ok: false }, new FormData())],
	] as const)("refuses a %s code for an account in the wrong state", async (_label, _id, call) => {
		const result = await call();

		expect(result.ok).toBe(false);
		expect(result.formError).toBeTruthy();
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("refuses a code for a historical account that cannot sign in", async () => {
		const result = await issueResetCode("target-viewer", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("Historical accounts");
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("🔴 refuses inside the 60-second cooldown, with a countdown", async () => {
		world.lockedRow = { id: "target-invited", status: "PENDING_ACTIVATION" };
		world.latestCodeAt = new Date(Date.now() - 5000);
		world.recentCodes = 1;

		const result = await issueSetupCode("target-invited", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toMatch(/Wait \d+ seconds?/);
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("🔴 refuses once five codes have been issued in the hour", async () => {
		world.lockedRow = { id: "target-gm", status: "ACTIVE" };
		world.latestCodeAt = new Date(Date.now() - 30 * 60 * 1000);
		world.recentCodes = 5;

		const result = await issueResetCode("target-gm", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("limit");
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	it("refuses when the account changed between reading it and locking it", async () => {
		world.lockedRow = { id: "target-invited", status: "DEACTIVATED" };

		const result = await issueSetupCode("target-invited", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("changed a moment ago");
		expect(issueAccountCode).not.toHaveBeenCalled();
	});
});

/* =============================================================================
   DEACTIVATION
   ========================================================================== */

describe("deactivation", () => {
	it("🔴 ends every session and withdraws every code in the same transaction, and never deletes", async () => {
		const result = await deactivateUser("target-viewer", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		expect(events).toEqual(["user.updateMany", "end sessions (in tx)", "revoke codes (in tx)", "audit"]);
		expect(deleteUserSessions).toHaveBeenCalledWith(tx, "target-viewer");
		expect(revokeAccountCodes).toHaveBeenCalledWith(tx, "target-viewer");
		const update = userUpdateMany.mock.calls[0][0] as { data: { status: string } };
		expect(update.data.status).toBe("DEACTIVATED");
	});

	it("writes exactly one audit row, naming the target, the actor and the sessions ended", async () => {
		await deactivateUser("target-viewer", { ok: false }, new FormData());

		expect(activityLogCreate).toHaveBeenCalledTimes(1);
		const data = activityLogCreate.mock.calls[0][0].data as Record<string, unknown> & {
			details: { sessionsEnded: number };
		};
		expect(data.action).toBe("USER_DEACTIVATED");
		expect(data.entityType).toBe("User");
		expect(data.entityId).toBe("target-viewer");
		expect(data.userId).toBe("actor-admin");
		expect(data.ipAddress).toBe("203.0.113.9");
		expect(data.details.sessionsEnded).toBe(2);
	});

	/**
	 * 🔴 THE LAST-ADMIN GUARD, in its non-concurrent form. The racing version
	 * needs real row locks and lives in the integration suite.
	 */
	it("🔴 refuses to deactivate the only active administrator", async () => {
		world.otherActiveAdmins = 0;

		const result = await deactivateUser("target-admin", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("only active administrator");
		// The transaction stopped before anything was ended or withdrawn.
		expect(deleteUserSessions).not.toHaveBeenCalled();
		expect(revokeAccountCodes).not.toHaveBeenCalled();
	});

	it("allows it when another active administrator remains", async () => {
		world.otherActiveAdmins = 1;

		const result = await deactivateUser("target-admin", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
	});

	it("records exactly one deactivation when two race", async () => {
		world.updateManyCount = 0;

		const result = await deactivateUser("target-viewer", { ok: false }, new FormData());

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("another window");
		expect(activityLogCreate).not.toHaveBeenCalled();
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
	it("restores an activated account to ACTIVE, with its existing password", async () => {
		const result = await reactivateUser("target-off", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		const update = userUpdateMany.mock.calls[0][0] as { data: { status: string } };
		expect(update.data.status).toBe("ACTIVE");
		expect(result.message).toContain("existing password");
		// Reactivation issues nothing: a forgotten password is a reset code, separately.
		expect(issueAccountCode).not.toHaveBeenCalled();
	});

	/**
	 * 🔴 Somebody invited and switched off before they ever set a password has
	 * no password to come back to.
	 */
	it("🔴 restores a never-activated account as an outstanding invitation", async () => {
		world.users.set(
			"target-off",
			row({ id: "target-off", role: "GM", status: "DEACTIVATED", activatedAt: null }),
		);

		const result = await reactivateUser("target-off", { ok: false }, new FormData());

		expect(result.ok).toBe(true);
		const update = userUpdateMany.mock.calls[0][0] as { data: { status: string } };
		expect(update.data.status).toBe("PENDING_ACTIVATION");
		expect(result.message).toContain("new setup code");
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
		expect(data.details.role).toEqual({ from: "TWD_VIEWER", to: "GM" });
	});

	it("🔴 refuses to demote the only active administrator", async () => {
		world.otherActiveAdmins = 0;

		const result = await changeUserRole("target-admin", { ok: false }, roleForm("GM"));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("only active administrator");
		expect(activityLogCreate).not.toHaveBeenCalled();
	});

	it("refuses a role that would move somebody between organisations", async () => {
		await expect(changeUserRole("target-slw", { ok: false }, roleForm("GM"))).rejects.toThrow("Forbidden");
	});

	it("refuses a no-op", async () => {
		const result = await changeUserRole("target-admin", { ok: false }, roleForm("ADMIN"));

		expect(result.ok).toBe(false);
		expect(result.formError).toContain("already");
	});
});

/* =============================================================================
   AUDIT
   ========================================================================== */

describe("audit", () => {
	it("writes exactly one correctly shaped row per mutating action", async () => {
		const cases: Array<[string, () => Promise<unknown>, string]> = [
			["invite", () => inviteUser({ ok: false }, inviteForm()), "USER_INVITED"],
			["deactivate", () => deactivateUser("target-viewer", { ok: false }, new FormData()), "USER_DEACTIVATED"],
			["reactivate", () => reactivateUser("target-off", { ok: false }, new FormData()), "USER_REACTIVATED"],
			["role change", () => changeUserRole("target-viewer", { ok: false }, roleForm("GM")), "USER_ROLE_CHANGED"],
			[
				"setup code",
				() => {
					world.lockedRow = { id: "target-invited", status: "PENDING_ACTIVATION" };
					return issueSetupCode("target-invited", { ok: false }, new FormData());
				},
				"USER_SETUP_CODE_ISSUED",
			],
			[
				"reset code",
				() => {
					world.lockedRow = { id: "target-gm", status: "ACTIVE" };
					return issueResetCode("target-gm", { ok: false }, new FormData());
				},
				"PASSWORD_RESET_CODE_ISSUED",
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

	it("🔴 never records a code, a password or a link", async () => {
		await inviteUser({ ok: false }, inviteForm());
		world.lockedRow = { id: "target-gm", status: "ACTIVE" };
		await issueResetCode("target-gm", { ok: false }, new FormData());

		const serialised = JSON.stringify(activityLogCreate.mock.calls);
		expect(serialised).not.toContain(CODE);
		expect(serialised).not.toContain("?code=");
		expect(serialised.toLowerCase()).not.toContain("password\":");
	});
});
