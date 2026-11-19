import { describe, expect, it } from "vitest";
import {
	reconcileDecision,
	volumeLooksAbsent,
} from "../reconcile-plan.mjs";

type Observation = {
	state: string;
	available: boolean;
	stagingAvailable: boolean;
	isRecoverTarget: boolean;
};
const observed = (overrides: Partial<Observation>): string =>
	reconcileDecision({
		state: "READY",
		available: true,
		stagingAvailable: false,
		isRecoverTarget: false,
		...overrides,
	});

describe("reconcile decisions", () => {
	it("leaves a verified READY version alone", () => {
		expect(observed({})).toBe("none");
	});
	it("marks a READY version whose bytes are gone or wrong", () => {
		expect(observed({ available: false })).toBe("mark-missing");
	});
	it("returns a MISSING version once its bytes match again, whatever its version number", () => {
		expect(observed({ state: "MISSING", available: true })).toBe("restore");
	});
	it("keeps a MISSING version missing while its bytes are still unavailable", () => {
		expect(observed({ state: "MISSING", available: false })).toBe("none");
		expect(observed({ state: "MISSING", available: false, stagingAvailable: true })).toBe("none");
	});
	it("recovers a quarantined upload only when the operator names it", () => {
		expect(observed({ state: "QUARANTINED", available: false, stagingAvailable: true })).toBe("none");
		expect(
			observed({ state: "QUARANTINED", available: false, stagingAvailable: true, isRecoverTarget: true }),
		).toBe("recover");
		expect(observed({ state: "PENDING", available: false, isRecoverTarget: true })).toBe("none");
	});
	it("never recovers FAILED uploads implicitly", () => {
		expect(observed({ state: "FAILED", available: true })).toBe("none");
	});
});

describe("unmounted volume guard", () => {
	it("refuses a root with recorded files but no Projects folder", () => {
		expect(volumeLooksAbsent({ localVersionCount: 3, projectsFolderPresent: false })).toBe(true);
	});
	it("allows an empty repository and a mounted one", () => {
		expect(volumeLooksAbsent({ localVersionCount: 0, projectsFolderPresent: false })).toBe(false);
		expect(volumeLooksAbsent({ localVersionCount: 3, projectsFolderPresent: true })).toBe(false);
	});
});
