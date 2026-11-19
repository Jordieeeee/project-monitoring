import { describe, expect, it } from "vitest";

import { extendRange, formatIsoRange } from "../calendar";

describe("extendRange", () => {
	it("starts a range on the first click", () => {
		expect(extendRange(null, "2026-11-05")).toEqual({ from: "2026-11-05", to: null });
	});

	it("closes the range on the second click, in either order", () => {
		expect(extendRange({ from: "2026-11-05", to: null }, "2026-11-19")).toEqual({ from: "2026-11-05", to: "2026-11-19" });
		expect(extendRange({ from: "2026-11-19", to: null }, "2026-11-05")).toEqual({ from: "2026-11-05", to: "2026-11-19" });
	});

	it("allows a one-day range", () => {
		expect(extendRange({ from: "2026-11-05", to: null }, "2026-11-05")).toEqual({ from: "2026-11-05", to: "2026-11-05" });
	});

	it("starts again after a finished range", () => {
		expect(extendRange({ from: "2026-11-01", to: "2026-11-19" }, "2026-10-03")).toEqual({ from: "2026-10-03", to: null });
	});
});

describe("formatIsoRange", () => {
	it("prints one day once", () => {
		expect(formatIsoRange("2026-11-19", "2026-11-19")).toBe("19 Nov 2026");
	});

	it("shares the month and year when they agree", () => {
		expect(formatIsoRange("2026-11-01", "2026-11-19")).toBe("1 – 19 Nov 2026");
		expect(formatIsoRange("2026-10-28", "2026-11-19")).toBe("28 Oct – 19 Nov 2026");
	});

	it("spells out both ends across a year", () => {
		expect(formatIsoRange("2025-12-28", "2026-01-03")).toBe("28 Dec 2025 – 3 Jan 2026");
	});
});
