import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Integration suite. Connects to the database in DATABASE_URL (.env.local) and
 * writes rows prefixed `__itest__`, which it deletes before and after the run.
 * Never point this at production data.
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
