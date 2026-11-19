/**
 * `.env.example` is the operator's checklist for a new backend PC, so every
 * variable the application reads must appear in it.
 *
 * This exists because it drifted once: the example and the deployment guide
 * named `NEXT_PUBLIC_APP_URL` while the code read `NEXT_PUBLIC_SITE_URL`, so a
 * fresh install that followed the guide built no invitation or password link.
 * Nothing failed until somebody needed one.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const SEARCH_ROOTS = ["app", "components", "lib", "scripts"];
const EXTENSIONS = [".ts", ".tsx", ".mjs"];

/** Read by the code but deliberately not operator configuration. */
const NOT_CONFIGURATION: Record<string, string> = {
	PATH: "inherited from the operating system",
	LANG: "inherited from the operating system",
	NODE_ENV: "set by Next.js",
	TESSDATA_PREFIX: "optional Tesseract override, passed through only when the host already sets it",
	SUPABASE_SERVICE_ROLE_KEY: "legacy alias of SUPABASE_SECRET_KEY, still accepted by `repository copy`",
};

function walk(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		if (entry === "node_modules" || entry === ".next" || entry === "__tests__") continue;
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (EXTENSIONS.some((ext) => entry.endsWith(ext))) out.push(full);
	}
	return out;
}

function variablesReadByCode(): Map<string, string[]> {
	const found = new Map<string, string[]>();
	for (const file of SEARCH_ROOTS.flatMap((dir) => walk(join(ROOT, dir)))) {
		for (const match of readFileSync(file, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
			const users = found.get(match[1]) ?? [];
			users.push(relative(ROOT, file));
			found.set(match[1], users);
		}
	}
	return found;
}

describe(".env.example", () => {
	const example = readFileSync(join(ROOT, ".env.example"), "utf8");
	const documented = new Set(
		[...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1]),
	);

	it("documents every variable the application reads", () => {
		const missing = [...variablesReadByCode()]
			.filter(([name]) => !documented.has(name) && !(name in NOT_CONFIGURATION))
			.map(([name, files]) => `${name} (read in ${[...new Set(files)].join(", ")})`);
		expect(missing).toEqual([]);
	});

	it("documents nothing the application no longer reads", () => {
		const read = variablesReadByCode();
		const stale = [...documented].filter((name) => !read.has(name));
		expect(stale).toEqual([]);
	});
});
