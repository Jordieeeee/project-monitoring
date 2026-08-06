/**
 * 🔴 NO CLIENT COMPONENT MAY REACH A MODULE THAT HOLDS A SECRET.
 *
 * `import "server-only"` already fails the build if a `'use client'` module
 * imports one of these — that is the mechanism. This file tests the RULE, and
 * the difference is worth stating, because the mechanism has three gaps this
 * closes:
 *
 *  1. `vitest.config.mts` aliases `server-only` to its no-op entry, so nothing
 *     under test would notice a violation.
 *  2. The build fails at the moment somebody tries it, which is late and
 *     expensive; this fails in `npm test`, in seconds, naming the exact chain.
 *  3. It reports the PATH, not just the fact. "components/x → lib/y → admin"
 *     is actionable; "server-only cannot be imported here" is a puzzle.
 *
 * It works by parsing the import graph statically — no bundler, no execution,
 * so a module that would throw on import is still analysed.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

/** Modules whose contents must never be reachable from the browser. */
const FORBIDDEN = [
	"lib/supabase/admin.ts",
	"lib/server/users/provider.ts",
	"lib/server/attachments/storage.ts",
	"lib/prisma.ts",
	"lib/authz.ts",
];

const SEARCH_ROOTS = ["app", "components", "lib"];
const EXTENSIONS = [".ts", ".tsx"];

function walk(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		if (entry === "node_modules" || entry === ".next") continue;
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) {
			walk(full, out);
		} else if (EXTENSIONS.some((ext) => entry.endsWith(ext))) {
			out.push(full);
		}
	}
	return out;
}

const FILES = SEARCH_ROOTS.flatMap((dir) => walk(join(ROOT, dir)));

const sources = new Map<string, string>();
function sourceOf(file: string): string {
	let text = sources.get(file);
	if (text === undefined) {
		text = readFileSync(file, "utf8");
		sources.set(file, text);
	}
	return text;
}

/**
 * A `'use client'` directive at the top of the file — the first statement,
 * not a mention of the string somewhere in a comment.
 */
function isClientModule(file: string): boolean {
	return /^\s*(?:\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(sourceOf(file));
}

/**
 * Every static import specifier in a file that survives compilation.
 *
 * 🔴 `import type` AND `export type` ARE SKIPPED, AND THAT IS CORRECT RATHER
 * THAN LENIENT. TypeScript erases a type-only import entirely — no `require`,
 * no module in the bundle, nothing at runtime — so `import type { AttachmentItem }
 * from "@/lib/server/attachments/queries"` in a client component ships no code
 * from that module and cannot leak anything from it. Counting those as
 * violations would flag `attachment-panel.tsx` and `user-row-actions.tsx`,
 * which are both correct, and the usual fate of a test that fails on correct
 * code is deletion.
 *
 * Inline type specifiers (`import { type Foo, bar }`) still pull the module in
 * for `bar`, so those are NOT skipped — only whole-clause type imports are.
 */
function importsOf(file: string): string[] {
	const text = sourceOf(file);
	const specifiers: string[] = [];
	const pattern =
		/(?:^|\n)\s*(import|export)(\s+type)?([\s\S]{0,200}?)from\s*["']([^"']+)["']/g;
	for (const match of text.matchAll(pattern)) {
		if (match[2]) continue; // `import type ... from` — erased at compile time
		specifiers.push(match[4]);
	}
	// Bare side-effect imports, e.g. `import "server-only"`.
	for (const match of text.matchAll(/(?:^|\n)\s*import\s*["']([^"']+)["']/g)) {
		specifiers.push(match[1]);
	}
	return specifiers;
}

/** Resolve a specifier to a repo-relative file, or null if it leaves the repo. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
	let base: string;
	if (specifier.startsWith("@/")) {
		base = join(ROOT, specifier.slice(2));
	} else if (specifier.startsWith(".")) {
		base = resolve(dirname(fromFile), specifier);
	} else {
		return null; // a package
	}

	for (const candidate of [
		base,
		...EXTENSIONS.map((ext) => `${base}${ext}`),
		...EXTENSIONS.map((ext) => join(base, `index${ext}`)),
	]) {
		try {
			if (statSync(candidate).isFile()) return relative(ROOT, candidate);
		} catch {
			/* not this one */
		}
	}
	return null;
}

/**
 * The chain from a client module to a forbidden one, or null.
 *
 * 🟢 A `'use server'` module is NOT followed. Next replaces a server-action
 * module with a client reference at the boundary, so its imports never reach
 * the browser bundle — which is exactly why `archive-project-dialog.tsx` may
 * import `lib/server/projects/actions.ts` and why the row-action dialogs in
 * `/users` may import `lib/server/users/actions.ts`. Treating those as
 * violations would make this test fail on correct code, and the usual response
 * to that is to delete the test.
 */
function chainToSecret(entry: string): string[] | null {
	const seen = new Set<string>();
	const stack: Array<{ file: string; path: string[] }> = [
		{ file: relative(ROOT, entry), path: [relative(ROOT, entry)] },
	];

	while (stack.length > 0) {
		const { file, path } = stack.pop()!;
		if (seen.has(file)) continue;
		seen.add(file);

		if (path.length > 1) {
			const text = sourceOf(join(ROOT, file));
			if (/^\s*(?:\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(text)) {
				continue;
			}
			if (FORBIDDEN.includes(file)) return path;
		}

		for (const specifier of importsOf(join(ROOT, file))) {
			const target = resolveSpecifier(join(ROOT, file), specifier);
			if (target && !seen.has(target)) {
				stack.push({ file: target, path: [...path, target] });
			}
		}
	}
	return null;
}

describe("secret containment", () => {
	it("finds the client modules it is supposed to be checking", () => {
		// A guard against the guard: if the directive test or the file walk ever
		// stops matching anything, every assertion below passes vacuously and
		// this file becomes decoration.
		const clientModules = FILES.filter(isClientModule);
		expect(clientModules.length).toBeGreaterThan(10);
	});

	it("resolves the modules it is protecting", () => {
		for (const file of FORBIDDEN) {
			expect(() => statSync(join(ROOT, file)), file).not.toThrow();
		}
	});

	it("🔴 no 'use client' module transitively imports a secret-bearing module", () => {
		const violations: string[] = [];

		for (const file of FILES.filter(isClientModule)) {
			const chain = chainToSecret(file);
			if (chain) violations.push(chain.join("\n    → "));
		}

		expect(violations, violations.join("\n\n")).toEqual([]);
	});

	it("🔴 lib/supabase/admin.ts declares server-only on its first line", () => {
		const source = readFileSync(join(ROOT, "lib/supabase/admin.ts"), "utf8");
		expect(source.trimStart().startsWith('import "server-only"')).toBe(true);
	});

	it("constructs no admin client at import time", () => {
		// A module-level singleton would build a client — and read the secret
		// key — merely because something imported the file. The factory means a
		// missing key surfaces on the one operation that needed it.
		const source = readFileSync(join(ROOT, "lib/supabase/admin.ts"), "utf8");
		expect(source).not.toMatch(/^const\s+\w+\s*=\s*createClient\(/m);
		expect(source).toMatch(/export function createAdminClient/);
	});

	/**
	 * The secret key is read in exactly two places, and each has a written
	 * justification (CLAUDE.md §5). A third appearing without one is the drift
	 * this catches.
	 */
	it("reads SUPABASE_SECRET_KEY in only the two modules entitled to", () => {
		const readers = FILES.filter(
			(file) =>
				// Tests read it to talk to the live project; they ship nowhere.
				!file.includes("__tests__") &&
				/process\.env\.SUPABASE_SECRET_KEY/.test(sourceOf(file)),
		).map((file) => relative(ROOT, file));

		expect(readers.sort()).toEqual([
			"lib/server/attachments/storage.ts",
			"lib/supabase/admin.ts",
		]);
	});
});
