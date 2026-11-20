/**
 * The 2026-11-19 register actions — createUser, updateUser, deleteUser —
 * against a mocked Prisma. What Postgres itself guarantees (the unique
 * indexes, the last-admin row locks) is covered by the integration suite;
 * this states who may do what, what is written, and which outcome Delete picks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const TWD = { id: "org-twd", name: "Tanauan Water District", type: "TWD" as const };
const PASSWORD = "Temporary-Pass-42";

const world = {
	actor: { id: "actor", orgId: TWD.id, role: "ADMIN", name: "Admin One", org: TWD } as Record<string, unknown>,
	target: null as Record<string, unknown> | null,
	takenEmail: false,
	takenUsername: false,
	otherAdmins: 2,
	records: 0,
};
const calls = {
	create: vi.fn(),
	updateMany: vi.fn(async (_args: unknown) => ({ count: 1 })),
	update: vi.fn(),
	delete: vi.fn(),
	audit: vi.fn(),
	codesDeleted: vi.fn(),
};
const { deleteUserSessions, revokeAccountCodes, recordCountsFor } = vi.hoisted(() => ({
	deleteUserSessions: vi.fn(async () => 1),
	revokeAccountCodes: vi.fn(),
	recordCountsFor: vi.fn(),
}));

vi.mock("@/lib/server/auth/session", () => ({ deleteUserSessions }));
vi.mock("@/lib/server/auth/account-codes", () => ({ issueAccountCode: vi.fn(), revokeAccountCodes }));
vi.mock("@/lib/server/auth/password", () => ({ hashPassword: async (value: string) => `hashed:${value}`, MAX_PASSWORD_LENGTH: 256 }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => world.actor }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => ({ get: () => null }) }));
vi.mock("../lookups", async (original) => ({
	...(await original<typeof import("../lookups")>()),
	defaultOrgForRole: async () => TWD,
	findProfileByEmail: async () => null,
	assertAdminRemains: async () => world.otherAdmins,
	recordCountsFor,
}));

const tx = {
	user: {
		create: (args: unknown) => calls.create(args),
		updateMany: (args: unknown) => calls.updateMany(args),
		update: (args: unknown) => calls.update(args),
		delete: (args: unknown) => calls.delete(args),
	},
	accountCode: { deleteMany: (args: unknown) => calls.codesDeleted(args) },
	activityLog: { create: (args: unknown) => calls.audit(args) },
	$queryRaw: async () => [{ username: "jreyes" }],
};
vi.mock("@/lib/prisma", () => ({
	prisma: {
		$transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
		user: {
			findFirst: async ({ where }: { where: Record<string, unknown> }) =>
				("email" in where && world.takenEmail) || ("username" in where && world.takenUsername) ? { id: "someone" } : null,
			findUnique: async () => world.target,
		},
	},
}));

const { createUser, updateUser, deleteUser } = await import("../actions");
const EMPTY = { ok: false };

function form(over: Record<string, string> = {}) {
	const data = new FormData();
	const fields = { name: "Maria Santos", username: "msantos", email: "Maria.Santos@tanauanwd.gov.ph", role: "GM", password: PASSWORD, ...over };
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
}
const audit = () => (calls.audit.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> }).data;

beforeEach(() => {
	vi.clearAllMocks();
	world.actor = { id: "actor", orgId: TWD.id, role: "ADMIN", name: "Admin One", org: TWD };
	world.target = { id: "target", name: "Juan Reyes", username: "jreyes", email: "juan@twd.test", role: "GM", status: "ACTIVE", orgId: TWD.id, activatedAt: new Date(), org: { name: TWD.name, type: "TWD" } };
	world.takenEmail = false;
	world.takenUsername = false;
	world.otherAdmins = 2;
	recordCountsFor.mockResolvedValue(0);
});

describe("createUser", () => {
	it("creates an ACTIVE account that must replace its temporary password, and audits it without the password", async () => {
		const result = await createUser(EMPTY, form());
		expect(result.ok).toBe(true);
		const data = (calls.create.mock.calls[0][0] as { data: Record<string, unknown> }).data;
		expect(data).toMatchObject({ email: "maria.santos@tanauanwd.gov.ph", username: "msantos", role: "GM", status: "ACTIVE", mustChangePassword: true, passwordHash: `hashed:${PASSWORD}` });
		expect(audit()).toMatchObject({ action: "USER_CREATED", userId: "actor" });
		expect(JSON.stringify(audit())).not.toContain(PASSWORD);
	});

	it("puts a taken username or address under its own field, and writes nothing", async () => {
		world.takenEmail = true;
		world.takenUsername = true;
		const result = await createUser(EMPTY, form());
		expect(result.fieldErrors?.email?.[0]).toMatch(/already uses/);
		expect(result.fieldErrors?.username?.[0]).toMatch(/taken/);
		expect(calls.create).not.toHaveBeenCalled();
	});

	it("refuses a weak temporary password and an invalid username as field errors", async () => {
		expect((await createUser(EMPTY, form({ password: "short1" }))).fieldErrors?.password).toBeTruthy();
		expect((await createUser(EMPTY, form({ username: "Has Space" }))).fieldErrors?.username).toBeTruthy();
		expect(calls.create).not.toHaveBeenCalled();
	});

	it("🔴 refuses a role the actor cannot assign, as a forbidden request rather than a field error", async () => {
		await expect(createUser(EMPTY, form({ role: "SLW_SUBMITTER" }))).rejects.toThrow();
		expect(calls.create).not.toHaveBeenCalled();
	});
});

describe("updateUser", () => {
	it("saves details and records each changed field", async () => {
		const result = await updateUser("target", EMPTY, form({ name: "Juan P. Reyes", username: "jreyes", email: "juan@twd.test", role: "GM", password: "" }));
		expect(result.ok).toBe(true);
		expect(audit()).toMatchObject({ action: "USER_UPDATED", details: { name: { from: "Juan Reyes", to: "Juan P. Reyes" } } });
		expect(deleteUserSessions).not.toHaveBeenCalled();
	});

	it("🔴 a new temporary password forces a change and ends every session", async () => {
		await updateUser("target", EMPTY, form({ name: "Juan Reyes", username: "jreyes", email: "juan@twd.test", role: "GM" }));
		const data = (calls.updateMany.mock.calls[0][0] as { data: Record<string, unknown> }).data;
		expect(data).toMatchObject({ mustChangePassword: true, passwordHash: `hashed:${PASSWORD}` });
		expect(deleteUserSessions).toHaveBeenCalledWith(tx, "target");
		expect(revokeAccountCodes).toHaveBeenCalled();
	});

	it("🔴 refuses to change your own role or set your own temporary password", async () => {
		world.target = { ...world.target!, id: "actor", role: "ADMIN" };
		expect((await updateUser("actor", EMPTY, form({ role: "GM", password: "" }))).fieldErrors?.role).toBeTruthy();
		expect((await updateUser("actor", EMPTY, form({ role: "ADMIN" }))).fieldErrors?.password).toBeTruthy();
		expect(calls.updateMany).not.toHaveBeenCalled();
	});

	it("🔴 refuses to demote the only active administrator", async () => {
		world.target = { ...world.target!, role: "ADMIN" };
		world.otherAdmins = 0;
		const result = await updateUser("target", EMPTY, form({ name: "Juan Reyes", username: "jreyes", email: "juan@twd.test", role: "GM", password: "" }));
		expect(result.formError).toMatch(/only active administrator/);
		expect(calls.audit).not.toHaveBeenCalled();
	});
});

describe("deleteUser", () => {
	it("erases an account with no records, with its unused codes, and audits the deletion", async () => {
		const result = await deleteUser("target", EMPTY, new FormData());
		expect(result.ok).toBe(true);
		expect(calls.codesDeleted).toHaveBeenCalled();
		expect(calls.delete).toHaveBeenCalledWith({ where: { id: "target" } });
		expect(audit()).toMatchObject({ action: "USER_DELETED", entityId: "target" });
	});

	it("🔴 keeps an account that has records: access removed, row and history kept", async () => {
		recordCountsFor.mockResolvedValue(12);
		const result = await deleteUser("target", EMPTY, new FormData());
		expect(result.message).toMatch(/past work still shows their name/);
		expect(calls.delete).not.toHaveBeenCalled();
		expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "DEACTIVATED" }) }));
		expect(deleteUserSessions).toHaveBeenCalledWith(tx, "target");
		expect(audit()).toMatchObject({ action: "USER_REMOVED", details: expect.objectContaining({ recordsKept: 12 }) });
	});

	it("🔴 a removed account gives up its username, and the audit row keeps the old one", async () => {
		recordCountsFor.mockResolvedValue(3);
		await deleteUser("target", EMPTY, new FormData());
		const parked = calls.update.mock.calls.at(-1)?.[0] as { data: { username: string } };
		expect(parked.data.username).toBe("removed-target");
		expect(audit()).toMatchObject({ details: expect.objectContaining({ username: "jreyes", usernameReleasedTo: "removed-target" }) });
	});

	it("🔴 refuses to delete yourself or the last active administrator", async () => {
		await expect(deleteUser("actor", EMPTY, new FormData())).rejects.toThrow();
		world.target = { ...world.target!, role: "ADMIN" };
		world.otherAdmins = 0;
		expect((await deleteUser("target", EMPTY, new FormData())).formError).toMatch(/only active administrator/);
		expect(calls.delete).not.toHaveBeenCalled();
	});
});
