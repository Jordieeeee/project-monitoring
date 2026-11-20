import { describe, expect, it } from "vitest";

import { USERNAME_PATTERN, normaliseUsername, releasedUsername, suggestUsername, usernameProblem } from "../usernames";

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

describe("releasedUsername", () => {
	it("parks a removed account on a valid, id-derived name that fits the column rule", () => {
		const parked = releasedUsername("9B46E4C7-cf5a-4817-b27a-d4912c9b3145");
		expect(parked).toBe("removed-9b46e4c7cf5a4817b27ad491");
		expect(parked).toHaveLength(32);
		expect(USERNAME_PATTERN.test(parked)).toBe(true);
	});

	it("gives two accounts two different names", () => {
		expect(releasedUsername("551f7a71-ce9e-4949-a6be-0731f900907e")).not.toBe(releasedUsername("504c07c4-ff20-4e2a-a0b8-9d0a4088a05c"));
	});
});
