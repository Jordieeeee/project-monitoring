import { describe, expect, it } from "vitest";

import { normaliseUsername, suggestUsername, usernameProblem } from "../usernames";

describe("usernames", () => {
	it("accepts the shapes the database accepts", () => {
		for (const ok of ["gm", "admin2", "m.santos", "jdela-cruz", "j_reyes"]) expect(usernameProblem(ok)).toBeNull();
	});

	it("refuses what the database CHECK would refuse", () => {
		for (const bad of ["", "a", ".gm", "-gm", "has space", "ñame", "x".repeat(33), "user@twd"]) {
			expect(usernameProblem(bad)).not.toBeNull();
		}
	});

	it("normalises case and surrounding space", () => {
		expect(normaliseUsername("  MSantos ")).toBe("msantos");
		expect(usernameProblem("  MSantos ")).toBeNull();
	});

	it("suggests initial + surname, without accents", () => {
		expect(suggestUsername("María Dela Cruz")).toBe("mdelacruz");
		expect(suggestUsername("Gloria")).toBe("gloria");
		expect(suggestUsername("  ")).toBe("");
	});
});
