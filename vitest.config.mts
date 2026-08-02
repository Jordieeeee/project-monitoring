import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/**
 * Default suite: fast, hermetic, no database. Integration tests hit the real
 * database and run separately via `npm run test:integration`.
 */
export default defineConfig({
	test: {
		environment: "node",
		include: ["**/__tests__/**/*.test.ts"],
		exclude: [
			"node_modules/**",
			".next/**",
			"**/__tests__/**/*.integration.test.ts",
		],
	},
	resolve: {
		alias: {
			// `server-only` throws outside a React Server environment; under test the
			// modules are imported directly, so resolve it to its no-op entry.
			"server-only": fileURLToPath(
				new URL("node_modules/server-only/empty.js", import.meta.url),
			),
			"@": root.replace(/\/$/, ""),
		},
	},
});
