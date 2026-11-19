import { createRequire } from "node:module";

import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	parseUtcTimestamp,
	TIMESTAMP_WITHOUT_TIME_ZONE_OID,
	configureUtcTimestamps,
} from "../utc-timestamps.mjs";

// pg's own parameter serializer; @types/pg does not declare this module.
const { prepareValue } = createRequire(import.meta.url)("pg/lib/utils") as {
	prepareValue: (value: unknown) => unknown;
};

const INSTANT = new Date("2026-11-19T06:24:20.066Z");
const STORED = "2026-11-19 06:24:20.066";

describe("configureUtcTimestamps", () => {
	const originalTz = process.env.TZ;
	const originalUtc = pg.defaults.parseInputDatesAsUTC;
	const originalParser = pg.types.getTypeParser(TIMESTAMP_WITHOUT_TIME_ZONE_OID);

	// The office server and the developer's Mac both run on Manila time, which
	// is exactly where pg's defaults go wrong. Node re-reads TZ when it changes.
	beforeEach(() => {
		process.env.TZ = "Asia/Manila";
	});
	afterEach(() => {
		process.env.TZ = originalTz;
		pg.defaults.parseInputDatesAsUTC = originalUtc;
		pg.types.setTypeParser(TIMESTAMP_WITHOUT_TIME_ZONE_OID, originalParser);
	});

	it("is needed: by default pg writes Manila wall-clock time and reads it back as Manila time", () => {
		expect(prepareValue(INSTANT)).toBe("2026-11-19T14:24:20.066+08:00");
		expect(originalParser(STORED).toISOString()).toBe("2026-11-18T22:24:20.066Z");
	});

	it("writes a Date as its UTC time, so the discarded offset no longer matters", () => {
		configureUtcTimestamps(pg);
		expect(prepareValue(INSTANT)).toBe("2026-11-19T06:24:20.066+00:00");
	});

	it("reads a stored value back as the same UTC instant", () => {
		configureUtcTimestamps(pg);
		expect(pg.types.getTypeParser(TIMESTAMP_WITHOUT_TIME_ZONE_OID)(STORED).toISOString()).toBe(
			INSTANT.toISOString(),
		);
	});

	it("parses PostgreSQL's text form, with or without milliseconds", () => {
		expect(parseUtcTimestamp(STORED).toISOString()).toBe(INSTANT.toISOString());
		expect(parseUtcTimestamp("2026-11-19 06:24:20").toISOString()).toBe("2026-11-19T06:24:20.000Z");
	});
});
