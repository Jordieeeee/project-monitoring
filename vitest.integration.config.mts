import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Integration suite. Every file connects ONLY to TWD_TEST_DATABASE_URL — a
 * disposable, fully migrated database on 127.0.0.1/localhost — and refuses to
 * run without it; none falls back to DATABASE_URL (.env.local, the live data).
 * Rows it writes are prefixed and deleted before and after the run.
 */
export default defineConfig({
	test: {
		environment: "node",
		include: ["**/__tests__/**/*.integration.test.ts"],
		exclude: ["node_modules/**", ".next/**"],
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 30_000,
	},
	resolve: {
		alias: {
			"server-only": fileURLToPath(
				new URL("node_modules/server-only/empty.js", import.meta.url),
			),
			"@": root.replace(/\/$/, ""),
		},
	},
});
