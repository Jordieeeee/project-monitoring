import { describe, expect, it } from "vitest";

import {
	countMismatches,
	cutoverRefusals,
	databaseIdentity,
	isLocalDatabaseUrl,
	libpqConnection,
	LOCAL_AUTH_MIGRATION,
	migrationProblems,
	planEmailAdoptions,
} from "../cutover-plan.mjs";

const SUPABASE = "postgresql://postgres.abc:s3cret%21@db.abc.supabase.co:5432/postgres?sslmode=require&pgbouncer=true";
const LOCAL = "postgresql://twd:pw@127.0.0.1:5432/twd";

type Facts = Parameters<typeof cutoverRefusals>[0];
const clean: Facts = {
	targetIsLocal: true,
	sameDatabase: false,
	targetTables: 0,
	unknownMigrations: [],
	unfinishedMigrations: [],
	sourceHasLocalAuth: false,
	cloudReferences: 0,
	unmappedAttachments: 0,
	emailCollisions: [],
	actorIsActiveAdmin: true,
};

describe("which databases the move may touch", () => {
	it("🔴 accepts only this machine as the target", () => {
		expect(isLocalDatabaseUrl(LOCAL)).toBe(true);
		expect(isLocalDatabaseUrl("postgres://twd:pw@localhost/twd")).toBe(true);
		expect(isLocalDatabaseUrl("postgresql://twd:pw@[::1]:5432/twd")).toBe(true);
		// Restoring onto Supabase itself, or any other server, is refused.
		expect(isLocalDatabaseUrl(SUPABASE)).toBe(false);
		expect(isLocalDatabaseUrl("postgresql://twd:pw@192.168.1.20/twd")).toBe(false);
		expect(isLocalDatabaseUrl("not a url")).toBe(false);
	});

	it("tells two databases apart by host, port and name, not by credentials", () => {
		expect(databaseIdentity(LOCAL)).toBe("127.0.0.1:5432/twd");
		expect(databaseIdentity("postgresql://other:x@127.0.0.1/twd")).toBe(databaseIdentity(LOCAL));
		expect(databaseIdentity("postgresql://twd:pw@127.0.0.1:5432/twd_rehearsal")).not.toBe(databaseIdentity(LOCAL));
	});

	it("🔴 keeps the password out of the command line and drops Prisma-only parameters", () => {
		const { dbname, password } = libpqConnection(SUPABASE);
		expect(password).toBe("s3cret!");
		expect(dbname).not.toContain("s3cret");
		expect(dbname).toContain("sslmode=require");
		expect(dbname).not.toContain("pgbouncer");
	});
});

describe("the source's migration history", () => {
	const repository = ["a_init", "b_rls", LOCAL_AUTH_MIGRATION];

	it("is fine when it is simply behind the checkout", () => {
		const rows = [{ migration_name: "a_init", finished_at: new Date(), rolled_back_at: null }];
		expect(migrationProblems(rows, repository)).toEqual({ unknown: [], unfinished: [] });
	});

	it("is a problem when the database is ahead of the checkout or a migration broke", () => {
		const rows = [
			{ migration_name: "a_init", finished_at: new Date(), rolled_back_at: null },
			{ migration_name: "b_rls", finished_at: null, rolled_back_at: null },
			{ migration_name: "z_future", finished_at: new Date(), rolled_back_at: null },
		];
		expect(migrationProblems(rows, repository)).toEqual({ unknown: ["z_future"], unfinished: ["b_rls"] });
	});
});

describe("adopting sign-in addresses", () => {
	// The live drift, verified 2026-08-06: ids match, addresses do not.
	const profiles = [
		{ id: "admin", email: "admin@twd.test" },
		{ id: "gm", email: "gm@twd.test" },
		{ id: "same", email: "same@tanauanwd.gov.ph" },
		{ id: "nosignin", email: "historic@slw.test" },
	];
	const auth = [
		{ id: "admin", email: "Admin@TanauanWD.gov.ph " },
		{ id: "gm", email: "gm@tanauanwd.gov.ph" },
		{ id: "same", email: "same@tanauanwd.gov.ph" },
		{ id: "stray", email: "stray@example.org" },
	];

	it("keeps the address each person actually signed in with", () => {
		const plan = planEmailAdoptions(profiles, auth);
		expect(plan.adoptions).toEqual([
			{ id: "admin", from: "admin@twd.test", to: "admin@tanauanwd.gov.ph" },
			{ id: "gm", from: "gm@twd.test", to: "gm@tanauanwd.gov.ph" },
		]);
		expect(plan.withoutAuth).toEqual(["nosignin"]);
		expect(plan.authWithoutProfile).toBe(1);
		expect(plan.collisions).toEqual([]);
	});

	it("🔴 finds two accounts that would end up with one address", () => {
		const plan = planEmailAdoptions(
			[
				{ id: "a", email: "old@twd.test" },
				{ id: "b", email: "shared@tanauanwd.gov.ph" },
			],
			[{ id: "a", email: "shared@tanauanwd.gov.ph" }],
		);
		expect(plan.collisions).toEqual([{ email: "shared@tanauanwd.gov.ph", ids: ["a", "b"] }]);
	});
});

describe("whether the move may start", () => {
	it("may, when everything is in order", () => {
		expect(cutoverRefusals(clean)).toEqual([]);
	});

	it.each([
		["a remote target", { targetIsLocal: false }, /on this server/],
		["the same database twice", { sameDatabase: true }, /same database/],
		["a target that already has tables", { targetTables: 3 }, /new, empty database/],
		["an unknown migration", { unknownMigrations: ["z"] }, /Update the checkout/],
		["an unfinished migration", { unfinishedMigrations: ["b"] }, /did not finish/],
		["a source that already has local sign-in", { sourceHasLocalAuth: true }, /not the Supabase database/],
		["files still in Supabase Storage", { cloudReferences: 8 }, /repository copy/],
		["attachments never imported", { unmappedAttachments: 2 }, /repository import/],
		["an address collision", { emailCollisions: [{ email: "x@y", ids: ["a", "b"] }] }, /x@y/],
		["an actor who is not an active administrator", { actorIsActiveAdmin: false }, /--actor/],
	] as const)("🔴 refuses %s", (_label, change, message) => {
		const refusals = cutoverRefusals({ ...clean, ...change } as Facts);
		expect(refusals).toHaveLength(1);
		expect(refusals[0]).toMatch(message);
	});
});

describe("checking the copy", () => {
	it("reports every table whose row count changed, and ignores migration bookkeeping", () => {
		expect(
			countMismatches(
				{ users: 3, documents: 1, activity_logs: 40, _prisma_migrations: 11 },
				{ users: 3, documents: 1, activity_logs: 39, _prisma_migrations: 12 },
			),
		).toEqual([{ table: "activity_logs", source: 40, target: 39 }]);
		expect(countMismatches({ attachments: 8 }, {})).toEqual([{ table: "attachments", source: 8, target: null }]);
	});
});
