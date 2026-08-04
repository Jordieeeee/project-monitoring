/**
 * The monitoring rules: variance, overdue detection and the S-curve.
 *
 * These are the figures the board reads, so they are tested exhaustively and in
 * isolation — no database, no identity, no rendering. The live-database
 * counterpart is `lib/server/dashboard/__tests__/dashboard.integration.test.ts`.
 */

import { describe, expect, it } from "vitest";

import {
	buildCurve,
	compareAttention,
	computeVariance,
	CRITICAL_BEHIND_SCALED,
	curvePeriods,
	curveSegments,
	daysSince,
	formatScaledMetric,
	hasPeriodEnded,
	METRIC_SCALE,
	resolvePeriodState,
	schedulePosition,
	STALE_RETURN_DAYS,
	summariseCurve,
	toScaledMetric,
	type CurveReport,
} from "@/lib/monitoring";

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** "now" for every test that depends on which periods have ended. */
const TODAY = utc("2026-08-04");

function report(overrides: Partial<CurveReport> = {}): CurveReport {
	return {
		id: "report-1",
		status: "APPROVED",
		actual: "50.00",
		revisionNo: 1,
		issues: null,
		returnedAt: null,
		...overrides,
	};
}

/** `days` before TODAY, as a return timestamp. */
function returnedDaysAgo(days: number): Date {
	return new Date(TODAY.getTime() - days * 24 * 60 * 60 * 1000);
}

describe("scaled metric conversion", () => {
	it("converts decimal strings to exact integers, never floats", () => {
		expect(METRIC_SCALE).toBe(100);
		expect(toScaledMetric("52.00")).toBe(5200);
		expect(toScaledMetric("52.5")).toBe(5250);
		expect(toScaledMetric("0")).toBe(0);
		expect(toScaledMetric("100.00")).toBe(10000);
		// 0.1 + 0.2 territory: exact in integer space.
		expect(toScaledMetric("0.10")! + toScaledMetric("0.20")!).toBe(30);
	});

	it("returns null rather than a guess for unusable input", () => {
		expect(toScaledMetric(null)).toBeNull();
		expect(toScaledMetric(undefined)).toBeNull();
		expect(toScaledMetric("")).toBeNull();
		expect(toScaledMetric("abc")).toBeNull();
		expect(toScaledMetric("-5.00")).toBeNull();
	});

	it("renders scaled integers back to two decimals", () => {
		expect(formatScaledMetric(800)).toBe("8.00");
		expect(formatScaledMetric(1250)).toBe("12.50");
		expect(formatScaledMetric(1205)).toBe("12.05");
		expect(formatScaledMetric(0)).toBe("0.00");
		expect(formatScaledMetric(-800)).toBe("-8.00");
	});
});

describe("has the period ended", () => {
	it("treats the current period as still open", () => {
		expect(hasPeriodEnded("2026-08", TODAY)).toBe(false);
	});

	it("treats every earlier period as ended", () => {
		expect(hasPeriodEnded("2026-07", TODAY)).toBe(true);
		expect(hasPeriodEnded("2025-12", TODAY)).toBe(true);
	});

	it("treats later periods as not ended", () => {
		expect(hasPeriodEnded("2026-09", TODAY)).toBe(false);
		expect(hasPeriodEnded("2027-01", TODAY)).toBe(false);
	});

	it("closes the period on the first day of the next one", () => {
		// The last day of August is still inside August.
		expect(hasPeriodEnded("2026-08", utc("2026-08-31"))).toBe(false);
		expect(hasPeriodEnded("2026-08", utc("2026-09-01"))).toBe(true);
	});

	it("rolls the year over correctly", () => {
		expect(hasPeriodEnded("2026-12", utc("2026-12-31"))).toBe(false);
		expect(hasPeriodEnded("2026-12", utc("2027-01-01"))).toBe(true);
	});
});

describe("period state", () => {
	it("ranks an approved figure above everything else", () => {
		expect(resolvePeriodState(["DRAFT", "SUBMITTED", "APPROVED"], true)).toBe(
			"APPROVED",
		);
	});

	it("calls a submission in flight pending, not overdue", () => {
		expect(resolvePeriodState(["SUBMITTED"], true)).toBe("PENDING_REVIEW");
		expect(resolvePeriodState(["SUBMITTED"], false)).toBe("PENDING_REVIEW");
	});

	it("keeps a returned report distinct from silence", () => {
		expect(resolvePeriodState(["RETURNED"], true)).toBe("RETURNED");
	});

	it("does not let a draft clear the obligation", () => {
		// A draft was never sent to TWD, so an ended period is still overdue.
		expect(resolvePeriodState(["DRAFT"], true)).toBe("OVERDUE");
		expect(resolvePeriodState(["DRAFT"], false)).toBe("DRAFT");
	});

	it("is overdue only once the period has ended", () => {
		expect(resolvePeriodState([], true)).toBe("OVERDUE");
		expect(resolvePeriodState([], false)).toBe("NOT_DUE");
	});
});

describe("variance", () => {
	it("states direction in words, not a pair to subtract", () => {
		const behind = computeVariance("52.00", "60.00");
		expect(behind).toEqual({
			text: "8.00% behind plan",
			state: "behind",
			severity: "behind",
			scaled: -800,
			magnitude: "8.00",
		});
	});

	it("recognises ahead and exactly on plan", () => {
		expect(computeVariance("65.00", "60.00")).toMatchObject({
			text: "5.00% ahead of plan",
			state: "ahead",
			severity: "ahead",
			scaled: 500,
		});
		expect(computeVariance("60.00", "60.00")).toMatchObject({
			text: "Exactly on plan",
			state: "on-plan",
			severity: "on-plan",
			scaled: 0,
		});
	});

	it("bands a shortfall of ten points or more as critical", () => {
		expect(CRITICAL_BEHIND_SCALED).toBe(1000);
		expect(computeVariance("50.01", "60.00")?.severity).toBe("behind");
		expect(computeVariance("50.00", "60.00")?.severity).toBe("critical");
		expect(computeVariance("49.99", "60.00")?.severity).toBe("critical");
	});

	it("is null — never zero — when either side is missing", () => {
		expect(computeVariance(null, "60.00")).toBeNull();
		expect(computeVariance("52.00", null)).toBeNull();
		expect(computeVariance(null, null)).toBeNull();
	});

	it("does not drift on fractional figures", () => {
		expect(computeVariance("33.33", "33.34")).toMatchObject({
			scaled: -1,
			magnitude: "0.01",
		});
	});
});

describe("building the curve", () => {
	const base = {
		startDate: utc("2026-05-01"),
		targetCompletionDate: utc("2026-08-31"),
		today: TODAY,
	};

	it("covers every period of the schedule, oldest first", () => {
		const periods = curvePeriods({
			...base,
			targets: new Map(),
			reports: new Map(),
		});
		expect(periods).toEqual(["2026-05", "2026-06", "2026-07", "2026-08"]);
	});

	it("widens to cover a report filed outside the schedule", () => {
		const curve = buildCurve({
			...base,
			targets: new Map(),
			reports: new Map([["2026-10", [report({ actual: "95.00" })]]]),
		});
		expect(curve.map((point) => point.period)).toEqual([
			"2026-05",
			"2026-06",
			"2026-07",
			"2026-08",
			"2026-09",
			"2026-10",
		]);
		expect(curve.at(-1)).toMatchObject({
			period: "2026-10",
			actual: "95.00",
			outsideSchedule: true,
		});
		expect(curve[0].outsideSchedule).toBe(false);
	});

	it("leaves a gap where no report was approved, and never interpolates", () => {
		const curve = buildCurve({
			...base,
			targets: new Map([
				["2026-05", "20.00"],
				["2026-06", "40.00"],
				["2026-07", "60.00"],
				["2026-08", "80.00"],
			]),
			reports: new Map([
				["2026-05", [report({ id: "r-may", actual: "18.00" })]],
				// June: nothing at all.
				["2026-07", [report({ id: "r-jul", actual: "55.00" })]],
			]),
		});

		const june = curve[1];
		expect(june.period).toBe("2026-06");
		expect(june.actual).toBeNull();
		expect(june.actualScaled).toBeNull();
		expect(june.variance).toBeNull();
		expect(june.state).toBe("OVERDUE");
		// The planned side is untouched by the gap.
		expect(june.planned).toBe("40.00");

		expect(curve[0]).toMatchObject({ actual: "18.00", reportId: "r-may" });
		expect(curve[2]).toMatchObject({ actual: "55.00", reportId: "r-jul" });
		expect(curve[2].variance).toMatchObject({ scaled: -500 });
	});

	it("plots nothing from a draft, submitted or returned report", () => {
		for (const status of ["DRAFT", "SUBMITTED", "RETURNED"] as const) {
			const curve = buildCurve({
				...base,
				targets: new Map([["2026-07", "60.00"]]),
				reports: new Map([
					["2026-07", [report({ status, actual: null, issues: null })]],
				]),
			});
			const july = curve.find((point) => point.period === "2026-07");
			expect(july?.actual).toBeNull();
			expect(july?.variance).toBeNull();
			expect(july?.reportId).toBeNull();
		}
	});

	it("takes the highest approved revision when a period has several", () => {
		const curve = buildCurve({
			...base,
			targets: new Map([["2026-07", "60.00"]]),
			reports: new Map([
				[
					"2026-07",
					[
						report({ id: "r-1", actual: "50.00", revisionNo: 1 }),
						report({ id: "r-2", actual: "58.00", revisionNo: 2 }),
						report({ id: "r-3", status: "SUBMITTED", actual: null, revisionNo: 3 }),
					],
				],
			]),
		});
		const july = curve.find((point) => point.period === "2026-07");
		expect(july).toMatchObject({ actual: "58.00", reportId: "r-2" });
	});

	it("handles a single-period project", () => {
		const curve = buildCurve({
			startDate: utc("2026-07-01"),
			targetCompletionDate: utc("2026-07-31"),
			today: TODAY,
			targets: new Map([["2026-07", "100.00"]]),
			reports: new Map([["2026-07", [report({ actual: "100.00" })]]]),
		});
		expect(curve).toHaveLength(1);
		expect(curve[0]).toMatchObject({
			period: "2026-07",
			actual: "100.00",
			planned: "100.00",
			state: "APPROVED",
		});
		expect(curve[0].variance).toMatchObject({ state: "on-plan" });
	});

	it("carries a baseline period with no report and no approved figure", () => {
		const curve = buildCurve({
			...base,
			targets: new Map([["2026-08", "80.00"]]),
			reports: new Map(),
		});
		const august = curve.find((point) => point.period === "2026-08");
		expect(august).toMatchObject({
			planned: "80.00",
			plannedScaled: 8000,
			actual: null,
			// August has not ended yet, so it is not overdue.
			state: "NOT_DUE",
		});
	});
});

describe("curve segments", () => {
	const curve = buildCurve({
		startDate: utc("2026-05-01"),
		targetCompletionDate: utc("2026-08-31"),
		today: TODAY,
		targets: new Map([
			["2026-05", "20.00"],
			["2026-06", "40.00"],
			["2026-07", "60.00"],
			["2026-08", "80.00"],
		]),
		reports: new Map([
			["2026-05", [report({ actual: "18.00" })]],
			["2026-07", [report({ actual: "55.00" })]],
			["2026-08", [report({ actual: "70.00" })]],
		]),
	});

	it("breaks the actual line at the gap instead of bridging it", () => {
		const segments = curveSegments(curve, "actual");
		expect(segments).toHaveLength(2);
		expect(segments[0]).toEqual([{ index: 0, value: 1800 }]);
		expect(segments[1]).toEqual([
			{ index: 2, value: 5500 },
			{ index: 3, value: 7000 },
		]);
	});

	it("keeps an unbroken planned line as one segment", () => {
		const segments = curveSegments(curve, "planned");
		expect(segments).toHaveLength(1);
		expect(segments[0]).toHaveLength(4);
	});

	it("returns nothing when a series is entirely empty", () => {
		const empty = buildCurve({
			startDate: utc("2026-05-01"),
			targetCompletionDate: utc("2026-06-30"),
			today: TODAY,
			targets: new Map(),
			reports: new Map(),
		});
		expect(curveSegments(empty, "planned")).toEqual([]);
		expect(curveSegments(empty, "actual")).toEqual([]);
	});
});

describe("summarising a project", () => {
	const schedule = {
		startDate: utc("2026-05-01"),
		targetCompletionDate: utc("2026-09-30"),
		today: TODAY,
	};
	const targets = new Map([
		["2026-05", "20.00"],
		["2026-06", "40.00"],
		["2026-07", "60.00"],
		["2026-08", "80.00"],
		["2026-09", "100.00"],
	]);

	it("takes the headline from the latest approved period, not the latest period", () => {
		const summary = summariseCurve(
			buildCurve({
				...schedule,
				targets,
				reports: new Map([
					["2026-05", [report({ actual: "20.00" })]],
					["2026-06", [report({ actual: "35.00" })]],
				]),
			}),
		);
		expect(summary.latest?.period).toBe("2026-06");
		// 35 against June's 40, never against July's 60.
		expect(summary.variance).toMatchObject({ scaled: -500 });
		expect(summary.approvedCount).toBe(2);
	});

	it("counts the silence since the last approved period", () => {
		const summary = summariseCurve(
			buildCurve({
				...schedule,
				targets,
				reports: new Map([["2026-05", [report({ actual: "20.00" })]]]),
			}),
		);
		// June and July ended with nothing; August is still open.
		expect(summary.overduePeriods).toEqual(["2026-06", "2026-07"]);
		expect(summary.endedSinceLastApproved).toBe(2);
		expect(summary.tier).toBe("overdue");
	});

	it("separates pending and returned periods from overdue ones", () => {
		const summary = summariseCurve(
			buildCurve({
				...schedule,
				targets,
				reports: new Map([
					["2026-05", [report({ status: "SUBMITTED", actual: null })]],
					["2026-06", [report({ status: "RETURNED", actual: null })]],
					["2026-07", []],
				]),
			}),
		);
		expect(summary.pendingPeriods).toEqual(["2026-05"]);
		expect(summary.returnedPeriods).toEqual(["2026-06"]);
		expect(summary.overduePeriods).toEqual(["2026-07"]);
		// A submitted figure is not progress: nothing was approved.
		expect(summary.approvedCount).toBe(0);
		expect(summary.latest).toBeNull();
		expect(summary.variance).toBeNull();
	});

	it("tiers a project with no approved record apart from one behind plan", () => {
		const noData = summariseCurve(
			buildCurve({
				startDate: utc("2026-08-01"),
				targetCompletionDate: utc("2026-12-31"),
				today: TODAY,
				targets: new Map([["2026-08", "10.00"]]),
				reports: new Map(),
			}),
		);
		expect(noData.tier).toBe("no-data");

		const behind = summariseCurve(
			buildCurve({
				startDate: utc("2026-07-01"),
				targetCompletionDate: utc("2026-12-31"),
				today: TODAY,
				targets: new Map([["2026-07", "60.00"]]),
				reports: new Map([["2026-07", [report({ actual: "52.00" })]]]),
			}),
		);
		expect(behind.tier).toBe("behind");

		const onTrack = summariseCurve(
			buildCurve({
				startDate: utc("2026-07-01"),
				targetCompletionDate: utc("2026-12-31"),
				today: TODAY,
				targets: new Map([["2026-07", "60.00"]]),
				reports: new Map([["2026-07", [report({ actual: "61.00" })]]]),
			}),
		);
		expect(onTrack.tier).toBe("on-track");
	});
});

describe("a returned report that was never resubmitted", () => {
	/**
	 * A schedule whose only ended period is the one under test, so nothing else
	 * can be overdue and the returned state is what decides the tier.
	 * 2026-07 has ended; 2026-08 is the current period; 2026-09 is future.
	 */
	const schedule = {
		startDate: utc("2026-07-01"),
		targetCompletionDate: utc("2026-09-30"),
		today: TODAY,
	};
	const targets = new Map([
		["2026-07", "60.00"],
		["2026-08", "80.00"],
		["2026-09", "100.00"],
	]);

	function curveWithReturn(
		daysAgo: number,
		status: "RETURNED" | "SUBMITTED" = "RETURNED",
	) {
		return buildCurve({
			...schedule,
			targets,
			reports: new Map([
				[
					"2026-07",
					[
						report({
							id: "r-returned",
							status,
							actual: null,
							returnedAt: returnedDaysAgo(daysAgo),
						}),
					],
				],
			]),
		});
	}

	/** The returned period itself. */
	const july = (points: ReturnType<typeof buildCurve>) =>
		points.find((point) => point.period === "2026-07")!;

	it("ages from the date TWD returned it", () => {
		const point = july(curveWithReturn(31));

		expect(point.state).toBe("RETURNED");
		expect(point.daysSinceReturn).toBe(31);
		expect(point.returnedAt).toEqual(returnedDaysAgo(31));
		expect(point.returnIsStale).toBe(true);
	});

	it("is fresh on the day it is returned and stale at the threshold", () => {
		expect(july(curveWithReturn(0)).daysSinceReturn).toBe(0);
		expect(july(curveWithReturn(0)).returnIsStale).toBe(false);
		expect(july(curveWithReturn(STALE_RETURN_DAYS - 1)).returnIsStale).toBe(false);
		expect(july(curveWithReturn(STALE_RETURN_DAYS)).returnIsStale).toBe(true);
		expect(july(curveWithReturn(STALE_RETURN_DAYS + 1)).returnIsStale).toBe(true);
	});

	it("is neither overdue nor pending — it is its own state", () => {
		const summary = summariseCurve(curveWithReturn(31));

		expect(summary.returnedPeriods).toEqual(["2026-07"]);
		expect(summary.overduePeriods).toEqual([]);
		expect(summary.pendingPeriods).toEqual([]);
		expect(summary.oldestReturn).toMatchObject({ period: "2026-07", days: 31 });
		expect(summary.staleReturnCount).toBe(1);
	});

	it("never counts as progress data", () => {
		const points = curveWithReturn(31);
		const point = july(points);

		// The figure behind a returned report is not loaded and not plotted.
		expect(point.actual).toBeNull();
		expect(point.actualScaled).toBeNull();
		expect(point.variance).toBeNull();
		expect(point.reportId).toBeNull();

		const summary = summariseCurve(points);
		expect(summary.approvedCount).toBe(0);
		expect(summary.latest).toBeNull();
		expect(summary.variance).toBeNull();
		// And it leaves no point on the actual curve to draw.
		expect(curveSegments(points, "actual")).toEqual([]);
	});

	it("resubmission clears the state, the age and the tier", () => {
		// `ReviewAction` is append-only, so the RETURN timestamp is still there.
		// What changed is the report's status, and that is what decides.
		const points = curveWithReturn(31, "SUBMITTED");
		const point = july(points);

		expect(point.state).toBe("PENDING_REVIEW");
		expect(point.returnedAt).toBeNull();
		expect(point.daysSinceReturn).toBeNull();
		expect(point.returnIsStale).toBe(false);

		const summary = summariseCurve(points);
		expect(summary.returnedPeriods).toEqual([]);
		expect(summary.oldestReturn).toBeNull();
		expect(summary.staleReturnCount).toBe(0);
		expect(summary.tier).not.toBe("returned");
	});

	it("approval clears it too, and only then does a figure appear", () => {
		const points = buildCurve({
			...schedule,
			targets,
			reports: new Map([
				[
					"2026-07",
					[
						report({
							id: "r-1",
							status: "RETURNED",
							actual: null,
							revisionNo: 1,
							returnedAt: returnedDaysAgo(31),
						}),
						report({
							id: "r-2",
							status: "APPROVED",
							actual: "58.00",
							revisionNo: 2,
						}),
					],
				],
			]),
		});
		const point = july(points);

		expect(point.state).toBe("APPROVED");
		expect(point.daysSinceReturn).toBeNull();
		expect(point.actual).toBe("58.00");
		expect(summariseCurve(points).returnedPeriods).toEqual([]);
	});

	it("reports the longest wait when several periods are outstanding", () => {
		const points = buildCurve({
			startDate: utc("2026-06-01"),
			targetCompletionDate: utc("2026-09-30"),
			today: TODAY,
			targets: new Map([
				["2026-06", "40.00"],
				["2026-07", "60.00"],
			]),
			reports: new Map([
				[
					"2026-06",
					[report({ id: "a", status: "RETURNED", actual: null, returnedAt: returnedDaysAgo(9) })],
				],
				[
					"2026-07",
					[report({ id: "b", status: "RETURNED", actual: null, returnedAt: returnedDaysAgo(45) })],
				],
			]),
		});
		const summary = summariseCurve(points);

		expect(summary.returnedPeriods).toEqual(["2026-06", "2026-07"]);
		// The one the GM should chase, not simply the first found.
		expect(summary.oldestReturn).toMatchObject({ period: "2026-07", days: 45 });
		// Only the 45-day one is stale; 9 days is still a request in flight.
		expect(summary.staleReturnCount).toBe(1);
	});

	it("puts the project in the returned tier, above behind and no-data", () => {
		expect(summariseCurve(curveWithReturn(31)).tier).toBe("returned");
	});

	it("yields to overdue when the project is also reporting nothing at all", () => {
		const points = buildCurve({
			startDate: utc("2026-06-01"),
			targetCompletionDate: utc("2026-09-30"),
			today: TODAY,
			targets: new Map([
				["2026-06", "40.00"],
				["2026-07", "60.00"],
			]),
			reports: new Map([
				// 2026-06 ended with nothing submitted at all.
				[
					"2026-07",
					[report({ status: "RETURNED", actual: null, returnedAt: returnedDaysAgo(31) })],
				],
			]),
		});
		const summary = summariseCurve(points);

		expect(summary.overduePeriods).toEqual(["2026-06"]);
		expect(summary.tier).toBe("overdue");
		// The return is still aged and still reported; it just is not the headline.
		expect(summary.oldestReturn?.days).toBe(31);
		expect(summary.returnedPeriods).toEqual(["2026-07"]);
	});

	it("survives a return with no recorded timestamp", () => {
		// Defensive: a RETURNED row whose ReviewAction is somehow unreadable is
		// still a returned period, just one that cannot be aged.
		const points = buildCurve({
			...schedule,
			targets,
			reports: new Map([
				["2026-07", [report({ status: "RETURNED", actual: null, returnedAt: null })]],
			]),
		});
		const point = july(points);
		const summary = summariseCurve(points);

		expect(point.state).toBe("RETURNED");
		expect(point.daysSinceReturn).toBeNull();
		expect(point.returnIsStale).toBe(false);
		expect(summary.returnedPeriods).toEqual(["2026-07"]);
		expect(summary.oldestReturn).toBeNull();
		expect(summary.tier).toBe("returned");
	});
});

describe("days since", () => {
	it("counts whole elapsed days and never goes negative", () => {
		expect(daysSince(utc("2026-08-04"), utc("2026-08-04"))).toBe(0);
		expect(daysSince(utc("2026-08-03"), utc("2026-08-04"))).toBe(1);
		expect(daysSince(utc("2026-07-04"), utc("2026-08-04"))).toBe(31);
		// A clock skew must not produce a negative wait.
		expect(daysSince(utc("2026-08-10"), utc("2026-08-04"))).toBe(0);
	});
});

describe("attention ordering", () => {
	const row = (overrides: Partial<Parameters<typeof compareAttention>[0]>) => ({
		tier: "on-track" as const,
		overdueCount: 0,
		returnAgeDays: null,
		varianceScaled: null,
		endedSinceLastApproved: 0,
		targetCompletionDate: utc("2026-12-31"),
		name: "Project",
		...overrides,
	});

	it("puts both kinds of silence above shortfall, and shortfall above the rest", () => {
		const rows = [
			row({ tier: "on-track", name: "E" }),
			row({ tier: "no-data", name: "D" }),
			row({ tier: "behind", varianceScaled: -200, name: "C" }),
			row({ tier: "returned", returnAgeDays: 3, name: "B" }),
			row({ tier: "overdue", overdueCount: 1, name: "A" }),
		].sort(compareAttention);
		expect(rows.map((entry) => entry.name)).toEqual(["A", "B", "C", "D", "E"]);
	});

	it("ranks a longer-unanswered return first within the returned tier", () => {
		const rows = [
			row({ tier: "returned", returnAgeDays: 2, name: "fresh" }),
			row({ tier: "returned", returnAgeDays: 40, name: "stale" }),
			row({ tier: "returned", returnAgeDays: 9, name: "middling" }),
		].sort(compareAttention);
		expect(rows.map((entry) => entry.name)).toEqual([
			"stale",
			"middling",
			"fresh",
		]);
	});

	it("uses return age to separate two equally overdue projects", () => {
		// Overdue AND ignoring a correction is worse than overdue alone.
		const rows = [
			row({ tier: "overdue", overdueCount: 2, returnAgeDays: null, name: "just-overdue" }),
			row({ tier: "overdue", overdueCount: 2, returnAgeDays: 21, name: "also-ignoring" }),
		].sort(compareAttention);
		expect(rows[0].name).toBe("also-ignoring");
	});

	it("puts more overdue periods first within the overdue tier", () => {
		const rows = [
			row({ tier: "overdue", overdueCount: 1, name: "one" }),
			row({ tier: "overdue", overdueCount: 4, name: "four" }),
		].sort(compareAttention);
		expect(rows[0].name).toBe("four");
	});

	it("puts the deeper shortfall first within the behind tier", () => {
		const rows = [
			row({ tier: "behind", varianceScaled: -200, name: "shallow" }),
			row({ tier: "behind", varianceScaled: -1800, name: "deep" }),
		].sort(compareAttention);
		expect(rows[0].name).toBe("deep");
	});

	it("breaks remaining ties by the nearer deadline, then by name", () => {
		const rows = [
			row({ name: "later", targetCompletionDate: utc("2027-06-30") }),
			row({ name: "sooner", targetCompletionDate: utc("2026-09-30") }),
			row({ name: "also-later", targetCompletionDate: utc("2027-06-30") }),
		].sort(compareAttention);
		expect(rows.map((entry) => entry.name)).toEqual([
			"sooner",
			"also-later",
			"later",
		]);
	});
});

describe("schedule position", () => {
	// 100-day schedule: 1 May to 9 August 2026.
	const original = {
		startDate: utc("2026-05-01"),
		targetCompletionDate: utc("2026-08-09"),
	};

	it("reads elapsed time against the schedule it is given", () => {
		const position = schedulePosition({
			which: "original",
			...original,
			actualScaled: null,
			today: utc("2026-06-20"),
		});
		// 50 of 100 days.
		expect(position.elapsedScaled).toBe(5000);
		expect(position.elapsedText).toBe("50.00");
		expect(position.againstScaled).toBeNull();
		expect(position.text).toBeNull();
		expect(position.isOverrun).toBe(false);
	});

	it("says behind the original and on track against the revised", () => {
		const today = utc("2026-08-04");
		// 62% built.
		const actualScaled = 6200;

		const originalPosition = schedulePosition({
			which: "original",
			...original,
			actualScaled,
			today,
		});
		const revisedPosition = schedulePosition({
			which: "revised",
			startDate: utc("2026-05-01"),
			targetCompletionDate: utc("2026-12-31"), // extended
			actualScaled,
			today,
		});

		expect(originalPosition.elapsedScaled).toBe(9500); // 95 of 100 days
		expect(originalPosition.state).toBe("behind");
		expect(originalPosition.text).toBe("33.00% behind of the original schedule");

		expect(revisedPosition.elapsedScaled).toBe(3893); // 95 of 244 days
		expect(revisedPosition.state).toBe("ahead");
		expect(revisedPosition.text).toContain("ahead of the revised schedule");
	});

	it("clamps to the schedule and flags an overrun", () => {
		const past = schedulePosition({
			which: "revised",
			...original,
			actualScaled: 8000,
			today: utc("2026-11-01"),
		});
		expect(past.elapsedScaled).toBe(10000);
		expect(past.isOverrun).toBe(true);

		const before = schedulePosition({
			which: "revised",
			...original,
			actualScaled: 0,
			today: utc("2026-01-01"),
		});
		expect(before.elapsedScaled).toBe(0);
		expect(before.isOverrun).toBe(false);
	});

	it("survives a zero-length schedule without dividing by zero", () => {
		const position = schedulePosition({
			which: "revised",
			startDate: utc("2026-05-01"),
			targetCompletionDate: utc("2026-05-01"),
			actualScaled: 5000,
			today: utc("2026-05-01"),
		});
		expect(Number.isFinite(position.elapsedScaled)).toBe(true);
		expect(position.elapsedScaled).toBe(0);
	});
});
