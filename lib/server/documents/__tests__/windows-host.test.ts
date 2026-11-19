import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

import {
	broadAccessFromSids,
	hardLinksUnsupported,
	windowsAclRemedy,
} from "../host-checks.mjs";
import {
	extractDescription,
	UNSUPPORTED_PLATFORM_ERROR,
} from "../description-processing.mjs";

const run = promisify(execFile);
const python = ["/opt/homebrew/bin/python3", "/usr/bin/python3", "/usr/local/bin/python3"].find(existsSync);

describe("Windows storage permissions", () => {
	it("flags broad groups by SID, including inherited defaults from a drive root", () => {
		const output = [
			"S-1-5-18", // SYSTEM
			"S-1-5-32-544", // Administrators
			"S-1-5-11", // Authenticated Users (inherited from D:\ by default)
			"S-1-5-32-545", // Users
			"S-1-5-32-545",
			"UNRESOLVED",
		].join("\r\n");
		expect(broadAccessFromSids(output)).toEqual(["Authenticated Users", "Users"]);
	});
	it("accepts a folder private to the service account, SYSTEM and Administrators", () => {
		expect(broadAccessFromSids("S-1-5-18\r\nS-1-5-32-544\r\nS-1-5-21-1-2-3-1001\r\n")).toEqual([]);
	});
	it("prints a remedy that removes inheritance and names SIDs, not localised group names", () => {
		const remedy = windowsAclRemedy("D:\\TWD-Repository\\Uploads", "TWD-SERVER\\twdsvc");
		expect(remedy).toContain("/inheritance:r");
		expect(remedy).toContain("*S-1-5-18");
		expect(remedy).toContain("TWD-SERVER\\twdsvc:(OI)(CI)M");
	});
	it("recognises filesystems without hard links", () => {
		expect(hardLinksUnsupported("EPERM")).toBe(true);
		expect(hardLinksUnsupported("EEXIST")).toBe(false);
	});
});

describe("automatic descriptions on a Windows backend", () => {
	it("never hands content to the unbounded extraction tools", async () => {
		const previous = process.env.DOCUMENT_PYTHON;
		process.env.DOCUMENT_PYTHON = "C:/Python/python.exe";
		try {
			await expect(
				extractDescription(new Uint8Array([1]), "application/pdf", "win32"),
			).resolves.toEqual({ description: null, source: null, error: UNSUPPORTED_PLATFORM_ERROR });
		} finally {
			if (previous === undefined) delete process.env.DOCUMENT_PYTHON;
			else process.env.DOCUMENT_PYTHON = previous;
		}
	});

	it.skipIf(!python)("the extractor refuses cleanly where resource limits do not exist", async () => {
		// Simulate Windows: make `import resource` fail exactly as it does there.
		const script = path.resolve("scripts/extract-document.py");
		const { stdout } = await run(python!, [
			"-I",
			"-c",
			"import sys, runpy; sys.modules['resource'] = None; sys.argv = [sys.argv[0], 'unused.pdf', 'application/pdf']; runpy.run_path(" + JSON.stringify(script) + ", run_name='__main__')",
		], { timeout: 10000 });
		expect(JSON.parse(stdout)).toMatchObject({ text: "", error: UNSUPPORTED_PLATFORM_ERROR });
	});
});
