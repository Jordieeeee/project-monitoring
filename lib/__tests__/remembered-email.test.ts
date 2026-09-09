import { beforeEach, describe, expect, it, vi } from "vitest";

import {
	clearRememberedEmail,
	readRememberedEmail,
	REMEMBERED_EMAIL_KEY,
	writeRememberedEmail,
} from "@/lib/remembered-email";

function useStorage(store: Record<string, string>) {
	vi.stubGlobal("localStorage", {
		getItem: (k: string) => store[k] ?? null,
		setItem: (k: string, v: string) => {
			store[k] = v;
		},
		removeItem: (k: string) => {
			delete store[k];
		},
	});
}

describe("remembered email", () => {
	beforeEach(() => vi.unstubAllGlobals());

	it("round-trips an address", () => {
		const store: Record<string, string> = {};
		useStorage(store);
		writeRememberedEmail("gm@tanauanwd.gov.ph");
		expect(store[REMEMBERED_EMAIL_KEY]).toBe("gm@tanauanwd.gov.ph");
		expect(readRememberedEmail()).toBe("gm@tanauanwd.gov.ph");
	});

	it("trims, so a stray space cannot produce a second entry", () => {
		const store: Record<string, string> = {};
		useStorage(store);
		writeRememberedEmail("  gm@tanauanwd.gov.ph  ");
		expect(store[REMEMBERED_EMAIL_KEY]).toBe("gm@tanauanwd.gov.ph");
	});

	it("clears rather than storing a blank address", () => {
		const store: Record<string, string> = { [REMEMBERED_EMAIL_KEY]: "old@x.test" };
		useStorage(store);
		writeRememberedEmail("   ");
		expect(store[REMEMBERED_EMAIL_KEY]).toBeUndefined();
	});

	it("clears on request", () => {
		const store: Record<string, string> = { [REMEMBERED_EMAIL_KEY]: "old@x.test" };
		useStorage(store);
		clearRememberedEmail();
		expect(store[REMEMBERED_EMAIL_KEY]).toBeUndefined();
	});

	it("reads empty, and never throws, when storage is denied", () => {
		vi.stubGlobal("localStorage", {
			getItem() {
				throw new Error("denied");
			},
			setItem() {
				throw new Error("denied");
			},
			removeItem() {
				throw new Error("denied");
			},
		});
		expect(readRememberedEmail()).toBe("");
		expect(() => writeRememberedEmail("a@b.test")).not.toThrow();
		expect(() => clearRememberedEmail()).not.toThrow();
	});
});
