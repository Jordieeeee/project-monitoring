import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	backupSetTime,
	retainedBackupSets,
} from "../backup-retention.mjs";
import {
	healthProblems,
	signatureDateFromVersion,
} from "../health-rules.mjs";

const run = promisify(execFile);
const script = path.resolve("scripts/repository.mjs");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const setName = (time: Date) => `${time.toISOString().replaceAll(":", "-")}-${randomUUID()}`;

describe("backup retention policy", () => {
	it("reads the start time from a set name and ignores anything else", () => {
		const time = new Date("2026-10-19T18:00:00.123Z");
		expect(backupSetTime(setName(time))?.toISOString()).toBe(time.toISOString());
		expect(backupSetTime("notes")).toBeNull();
		expect(backupSetTime("../2026-10-19T18-00-00.123Z-x")).toBeNull();
	});

	it("keeps 14 daily, 8 weekly and 12 monthly sets from a year of nightly backups", () => {
		const start = Date.UTC(2025, 9, 20, 18);
		const sets = Array.from({ length: 365 }, (_, day) => {
			const time = new Date(start + day * 86_400_000);
			return { name: setName(time), time };
		});
		const keep = retainedBackupSets(sets);
		const kept = sets.filter((set) => keep.has(set.name));
		// 14 daily; the 8 weekly and 12 monthly picks overlap with them and each other.
		expect(kept.length).toBeGreaterThanOrEqual(14 + 6);
		expect(kept.length).toBeLessThanOrEqual(14 + 8 + 12);
		const newestFourteen = sets.slice(-14).map((set) => set.name);
		expect(newestFourteen.every((name) => keep.has(name))).toBe(true);
		expect(keep.has(sets[0].name)).toBe(false);
	});

	it("keeps only the newest set of a day that has several", () => {
		const morning = new Date("2026-10-19T01:00:00.000Z");
		const evening = new Date("2026-10-19T18:00:00.000Z");
		const sets = [{ name: setName(morning), time: morning }, { name: setName(evening), time: evening }];
		const keep = retainedBackupSets(sets, { daily: 1, weekly: 0, monthly: 0 });
		expect([...keep]).toEqual([sets[1].name]);
	});

	it("always keeps the newest set", () => {
		const time = new Date("2026-10-19T18:00:00.000Z");
		const only = { name: setName(time), time };
		expect(retainedBackupSets([only], { daily: 0, weekly: 0, monthly: 0 }).has(only.name)).toBe(true);
	});
});

describe("health rules", () => {
	const now = new Date("2026-10-19T08:00:00.000Z");
	const healthy = {
		now,
		backupDestinationAvailable: true,
		lastBackupAt: new Date("2026-10-18T18:00:00.000Z"),
		signaturesBuiltAt: new Date("2026-10-19T02:00:00.000Z"),
		storageFreeBytes: 50 * 1024 ** 3,
		reserveBytes: 10 * 1024 ** 3,
		backupFreeBytes: 100 * 1024 ** 3,
		nextBackupBytes: 1024 ** 3,
		missing: 0,
		quarantined: 0,
		stuckUploads: 0,
		stuckDescriptions: 0,
	};

	it("reports nothing for a healthy server", () => {
		expect(healthProblems(healthy)).toEqual([]);
	});

	it.each([
		["a disconnected backup drive", { backupDestinationAvailable: false }, /not connected/],
		["two missed backups", { lastBackupAt: new Date("2026-10-17T18:00:00.000Z") }, /38 hours old/],
		["stale signatures a day before uploads stop", { signaturesBuiltAt: new Date("2026-10-16T08:00:00.000Z") }, /3 days old/],
		["unreadable signatures", { signaturesBuiltAt: null }, /could not be read/],
		["low storage", { storageFreeBytes: 15 * 1024 ** 3 }, /uploads stop at 10240 MiB/],
		["a full backup drive", { backupFreeBytes: 512 * 1024 ** 2 }, /next backup needs/],
		["missing files", { missing: 2 }, /2 document version/],
		["quarantined uploads", { quarantined: 1 }, /awaiting review/],
		["a stopped description worker", { stuckDescriptions: 3 }, /description worker/],
	])("flags %s", (_label, change, message) => {
		const problems = healthProblems({ ...healthy, ...change });
		expect(problems).toHaveLength(1);
		expect(problems[0]).toMatch(message);
	});

	it("reads ClamAV's signature build date", () => {
		expect(signatureDateFromVersion("ClamAV 1.5.4/28150/Sun Oct 11 14:26:01 2026\n")?.getDate()).toBe(11);
		expect(signatureDateFromVersion("ClamAV 1.5.4")).toBeNull();
	});
});

// Each case starts the operator CLI as a child process, which under a full
// parallel test run can take several seconds to boot.
describe("verify and prune against a real backup drive", { timeout: 30_000 }, () => {
	let directory: string;
	let backupRoot: string;
	beforeEach(async () => {
		directory = await mkdtemp(path.join(tmpdir(), "twd-backup-ops-"));
		backupRoot = path.join(directory, "drive");
		await mkdir(backupRoot);
	});
	afterEach(async () => {
		await rm(directory, { recursive: true, force: true });
	});
	// No .env.local in cwd and no database URL: these commands must not need one.
	const operator = (...args: string[]) =>
		run(process.execPath, [script, ...args], {
			cwd: directory,
			env: { PATH: process.env.PATH, NODE_ENV: "test", DOCUMENT_BACKUP_ROOT: backupRoot },
			timeout: 15000,
			encoding: "utf8",
		});

	async function writeSet(time: Date, options: { complete?: boolean; corrupt?: boolean } = {}) {
		const name = setName(time);
		const set = path.join(backupRoot, name);
		const key = "Projects/p1/PDF/d1/v1.pdf";
		const file = Buffer.from("%PDF-1.4 stored");
		const dump = Buffer.from("database dump");
		await mkdir(path.join(set, "files/Projects/p1/PDF/d1"), { recursive: true });
		await writeFile(path.join(set, "files", key), options.corrupt ? Buffer.from("%PDF-1.4 altered") : file);
		await writeFile(path.join(set, "database.dump"), dump);
		if (options.complete !== false)
			await writeFile(path.join(set, "manifest.json"), JSON.stringify({
				completedAt: time.toISOString(),
				databaseSha256: sha(dump),
				files: [
					{ id: "v1", key, size: file.length, sha256: sha(file), state: "READY" },
					{ id: "v2", state: "PENDING", missing: true },
				],
			}));
		return name;
	}

	it("verifies the newest complete set and reports what was never captured", async () => {
		await writeSet(new Date("2026-10-18T18:00:00.000Z"));
		const newest = await writeSet(new Date("2026-10-19T18:00:00.000Z"));
		const { stdout } = await operator("verify", "--latest");
		expect(JSON.parse(stdout)).toMatchObject({
			backupSet: newest,
			databaseVerified: true,
			filesVerified: 1,
			notCaptured: [{ versionId: "v2", state: "PENDING" }],
			problems: [],
		});
	});

	it("fails when a backed-up file no longer matches its manifest", async () => {
		await writeSet(new Date("2026-10-19T18:00:00.000Z"), { corrupt: true });
		await expect(operator("verify", "--latest")).rejects.toMatchObject({
			code: 1,
			stdout: expect.stringContaining("size or checksum mismatch"),
		});
	});

	it("refuses a set name that is not a backup set", async () => {
		await expect(operator("verify", "../../etc")).rejects.toMatchObject({
			code: 1,
			stderr: expect.stringContaining("Name a backup set directory"),
		});
	});

	it("prunes only with --apply, never the newest set or an unfinished one", async () => {
		const start = Date.UTC(2026, 8, 1, 18);
		const names: string[] = [];
		for (let day = 0; day < 30; day++) names.push(await writeSet(new Date(start + day * 86_400_000)));
		const unfinished = await writeSet(new Date(start - 86_400_000), { complete: false });

		const dryRun = await operator("prune");
		expect(dryRun.stdout).toContain("would delete");
		expect((await readdir(backupRoot)).length).toBe(31);

		const { stdout } = await operator("prune", "--apply");
		const summary = JSON.parse(stdout.trim().split("\n").at(-1)!);
		const remaining = await readdir(backupRoot);
		expect(summary.deleted).toBeGreaterThan(0);
		expect(remaining).toContain(names.at(-1));
		expect(remaining).toContain(unfinished);
		expect(summary.incompleteSetsLeftForReview).toEqual([unfinished]);
		expect(remaining.length).toBe(31 - summary.deleted);
	});

	it("needs no stopped writes or administrator identity to prune old backups", async () => {
		await writeSet(new Date("2026-10-19T18:00:00.000Z"));
		await expect(operator("prune", "--apply")).resolves.toMatchObject({ stdout: expect.stringContaining('"deleted":0') });
	});
});
