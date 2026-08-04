import type { ReportStatus } from "@prisma/client";

import {
	comparePeriods,
	formatPeriod,
	generatePeriods,
	MAX_PERIODS_PER_PROJECT,
	nextPeriod,
	periodOf,
	type Period,
} from "@/lib/periods";
import {
	PRIMARY_METRIC,
	primaryMetricDelta,
	toScaledInteger,
} from "@/lib/report-fields";

/**
 * Monitoring rules: variance, overdue detection and the S-curve.
 *
 * THE SINGLE DEFINITION. The portfolio row, the project drill-down and (later)
 * the export all read their figures from here, so no two surfaces can compute
 * a different number for the same project. `lib/server/dashboard/queries.ts` is
 * the only caller that feeds it database rows.
 *
 * Pure and client-safe: no database, no identity, no authorization. Every
 * period assumption is delegated to `lib/periods.ts` and every unit assumption
 * to `PRIMARY_METRIC` in `lib/report-fields.ts` — the two things the client has
 * not confirmed (CLAUDE.md §8, questions 1 and 2).
 *
 * ARITHMETIC. Percentages arrive as decimal strings from Prisma `Decimal`
 * columns (`.toString()`, never `.toNumber()`) and are converted to exact
 * integers scaled by `METRIC_SCALE` before any comparison or subtraction. No
 * displayed figure passes through a float. The one exception is
 * `schedulePosition`, which divides integer day counts — documented there.
 */

/** Percent × 100, from the primary metric's own declaration. */
export const METRIC_SCALE = 10 ** (PRIMARY_METRIC.decimals ?? 0);

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days elapsed since `date`, never negative. */
export function daysSince(date: Date, today: Date = new Date()): number {
	return Math.max(0, Math.floor((today.getTime() - date.getTime()) / MS_PER_DAY));
}

/**
 * A return left unanswered this long is stale.
 *
 * Reporting is monthly (`lib/periods.ts`), so a correction still outstanding
 * after two weeks will most likely miss the next period as well — one bad
 * period quietly becomes two. Below this it is a request in flight; at or above
 * it, it is a stall.
 */
export const STALE_RETURN_DAYS = 14;

/** Behind by this much or more is a different kind of problem: 10.00 points. */
export const CRITICAL_BEHIND_SCALED = 10 * METRIC_SCALE;

/** Decimal string -> exact scaled integer, or null when unusable. */
export function toScaledMetric(raw: string | null | undefined): number | null {
	if (raw === null || raw === undefined || raw === "") return null;
	return toScaledInteger(PRIMARY_METRIC, raw);
}

/** Scaled integer -> canonical decimal string, e.g. 800 -> "8.00". */
export function formatScaledMetric(scaled: number): string {
	const decimals = PRIMARY_METRIC.decimals ?? 0;
	const negative = scaled < 0;
	const absolute = Math.abs(scaled);
	const whole = Math.floor(absolute / METRIC_SCALE);
	const fraction = `${absolute % METRIC_SCALE}`.padStart(decimals, "0");
	const body = decimals === 0 ? `${whole}` : `${whole}.${fraction}`;
	return negative ? `-${body}` : body;
}

/* ------------------------------------------------------------------ */
/* Period state                                                        */
/* ------------------------------------------------------------------ */

/**
 * What one reporting period holds. Exactly one of these applies, and only
 * APPROVED carries a figure — everything else is workflow state, which the
 * dashboard must never present as progress.
 */
export type PeriodState =
	| "APPROVED"
	| "PENDING_REVIEW"
	| "RETURNED"
	| "OVERDUE"
	| "DRAFT"
	| "NOT_DUE";

export const PERIOD_STATE_LABELS: Record<PeriodState, string> = {
	APPROVED: "Approved",
	PENDING_REVIEW: "Awaiting review",
	RETURNED: "Returned",
	OVERDUE: "Overdue",
	DRAFT: "Draft only",
	NOT_DUE: "Not yet due",
};

export const PERIOD_STATE_MEANING: Record<PeriodState, string> = {
	APPROVED: "TWD accepted this figure. It is part of the official record.",
	PENDING_REVIEW:
		"South Luzon Water submitted this period. It is not a figure until the General Manager approves it.",
	RETURNED:
		"TWD sent this period back for correction and is still waiting for it. Nothing has been resubmitted.",
	OVERDUE: "This period ended and nothing has been submitted for it.",
	DRAFT: "A draft exists but has not been submitted to TWD.",
	NOT_DUE: "This period has not ended yet.",
};

/**
 * Has this period ended?
 *
 * A monthly period ends at the last instant of its month, so it has ended
 * exactly when it precedes the period containing `today`. The current month is
 * never overdue: SLW still has time to report it. Period keys sort
 * lexicographically in chronological order, which is what makes this a string
 * comparison rather than date arithmetic.
 */
export function hasPeriodEnded(period: Period, today: Date = new Date()): boolean {
	return comparePeriods(period, periodOf(today)) < 0;
}

/**
 * The state of one period, from every report revision filed against it.
 *
 * Priority is deliberate: an approved figure outranks anything else, a
 * submission in flight outranks silence, and a draft never clears the
 * obligation — it was never sent to TWD.
 */
export function resolvePeriodState(
	statuses: readonly ReportStatus[],
	ended: boolean,
): PeriodState {
	if (statuses.includes("APPROVED")) return "APPROVED";
	if (statuses.includes("SUBMITTED")) return "PENDING_REVIEW";
	if (statuses.includes("RETURNED")) return "RETURNED";
	if (ended) return "OVERDUE";
	if (statuses.includes("DRAFT")) return "DRAFT";
	return "NOT_DUE";
}

/* ------------------------------------------------------------------ */
/* Variance                                                            */
/* ------------------------------------------------------------------ */

export type VarianceSeverity = "critical" | "behind" | "on-plan" | "ahead";

export type Variance = {
	/** Direction in words, e.g. "8.00% behind plan". Never a pair to subtract. */
	text: string;
	state: "ahead" | "on-plan" | "behind";
	severity: VarianceSeverity;
	/** actual − planned, in scaled metric units. Negative means behind. */
	scaled: number;
	/** Absolute magnitude as a decimal string, e.g. "8.00". */
	magnitude: string;
};

/**
 * Variance for one period. Null when either side is missing — an absent
 * baseline or an unapproved period reads as "no comparison", never as zero.
 *
 * The wording comes from `primaryMetricDelta`, which the review screen already
 * uses, so a figure never changes its sentence between review and dashboard.
 */
export function computeVariance(
	actual: string | null | undefined,
	planned: string | null | undefined,
): Variance | null {
	const actualScaled = toScaledMetric(actual);
	const plannedScaled = toScaledMetric(planned);
	if (actualScaled === null || plannedScaled === null) return null;

	const delta = primaryMetricDelta(actual as string, planned as string);
	if (!delta) return null;

	const scaled = actualScaled - plannedScaled;
	return {
		text: delta.text,
		state: delta.state,
		severity:
			scaled <= -CRITICAL_BEHIND_SCALED
				? "critical"
				: scaled < 0
					? "behind"
					: scaled === 0
						? "on-plan"
						: "ahead",
		scaled,
		magnitude: formatScaledMetric(Math.abs(scaled)),
	};
}

/* ------------------------------------------------------------------ */
/* The S-curve                                                         */
/* ------------------------------------------------------------------ */

/**
 * One report row as the curve needs it, already stringified off `Decimal`.
 *
 * `actual` and `issues` are null on rows read as workflow state only: the
 * figures behind an unapproved report are never loaded, so they cannot leak
 * into the chart even by accident.
 */
export type CurveReport = {
	id: string;
	status: ReportStatus;
	/** `actualPercentage` as a decimal string. Only ever set on APPROVED rows. */
	actual: string | null;
	revisionNo: number;
	issues: string | null;
	/**
	 * When TWD last returned this report, from its most recent `RETURN`
	 * ReviewAction. A timestamp, never the comment — the reason TWD gave is the
	 * submitter's to read on the report, not portfolio metadata.
	 *
	 * `ReviewAction` is append-only, so this stays set after a resubmission. It
	 * is only ever READ on a row whose current status is still RETURNED, which
	 * is what makes resubmission clear the state rather than merely age it.
	 */
	returnedAt: Date | null;
};

/**
 * One period on the chart and one row in the table under it.
 *
 * `actualScaled === null` is a GAP — the period holds no approved figure and
 * the line breaks there. Nothing is ever interpolated: a number nobody reported
 * and the GM never approved does not exist.
 */
export type CurvePoint = {
	period: Period;
	label: string;
	/** Baseline for this period as a decimal string, or null when unset. */
	planned: string | null;
	plannedScaled: number | null;
	/** APPROVED figure for this period as a decimal string, or null. */
	actual: string | null;
	actualScaled: number | null;
	variance: Variance | null;
	state: PeriodState;
	/** The approved report behind `actual`, for the link to the record. */
	reportId: string | null;
	/** Issues reported on the approved report for this period. */
	issues: string | null;
	hasEnded: boolean;
	/** True when the period lies outside the project's scheduled span. */
	outsideSchedule: boolean;
	/**
	 * When TWD returned this period, set ONLY while it is still RETURNED. A
	 * resubmission moves the period to PENDING_REVIEW and this goes back to null.
	 */
	returnedAt: Date | null;
	/** How long TWD has been waiting for the correction. Null unless RETURNED. */
	daysSinceReturn: number | null;
	/** The wait has passed `STALE_RETURN_DAYS`. */
	returnIsStale: boolean;
};

export type BuildCurveInput = {
	/** Current (revised) project dates — the obligation in force today. */
	startDate: Date;
	targetCompletionDate: Date;
	/** Baseline rows: period -> plannedPercentage as a decimal string. */
	targets: ReadonlyMap<Period, string>;
	/** Every report filed against the project, grouped by period. */
	reports: ReadonlyMap<Period, readonly CurveReport[]>;
	today?: Date;
};

/**
 * The periods the chart covers: the scheduled span, widened to reach any
 * baseline or report period outside it. A report filed after an overrun still
 * appears; the span never silently swallows data.
 *
 * The result is CONTIGUOUS. Widening to an outlying period fills in everything
 * between, because an axis that jumps from August to October would draw two
 * unrelated periods as neighbours and hide the months nobody reported — the
 * exact silence this module exists to surface.
 */
export function curvePeriods(input: BuildCurveInput): Period[] {
	const known = [
		...generatePeriods(input.startDate, input.targetCompletionDate),
		...input.targets.keys(),
		...input.reports.keys(),
	].sort(comparePeriods);
	if (known.length === 0) return [];

	const last = known[known.length - 1];
	const periods: Period[] = [];
	let current = known[0];
	while (comparePeriods(current, last) <= 0) {
		periods.push(current);
		if (periods.length >= MAX_PERIODS_PER_PROJECT) break;
		current = nextPeriod(current);
	}
	return periods;
}

/** The highest revision for a period holding a given status, if any. */
function latestWithStatus(
	reports: readonly CurveReport[] | undefined,
	status: ReportStatus,
): CurveReport | null {
	if (!reports) return null;
	return (
		reports
			.filter((report) => report.status === status)
			.sort((a, b) => b.revisionNo - a.revisionNo)[0] ?? null
	);
}

export function buildCurve(input: BuildCurveInput): CurvePoint[] {
	const today = input.today ?? new Date();
	const span = new Set(generatePeriods(input.startDate, input.targetCompletionDate));

	return curvePeriods(input).map((period) => {
		const reports = input.reports.get(period);
		const statuses = (reports ?? []).map((report) => report.status);
		const ended = hasPeriodEnded(period, today);
		const state = resolvePeriodState(statuses, ended);

		const approved = latestWithStatus(reports, "APPROVED");
		const planned = input.targets.get(period) ?? null;
		const actual = approved?.actual ?? null;

		/**
		 * Aging is read off the RETURNED row and only while the period is still
		 * in that state. The moment SLW resubmits, the row becomes SUBMITTED, the
		 * period resolves to PENDING_REVIEW, and the clock disappears rather than
		 * carrying on counting against a request that has been answered.
		 */
		const returned =
			state === "RETURNED" ? latestWithStatus(reports, "RETURNED") : null;
		const returnedAt = returned?.returnedAt ?? null;
		const daysSinceReturn =
			returnedAt === null ? null : daysSince(returnedAt, today);

		return {
			period,
			label: formatPeriod(period),
			planned,
			plannedScaled: toScaledMetric(planned),
			actual,
			actualScaled: toScaledMetric(actual),
			variance: computeVariance(actual, planned),
			state,
			reportId: approved?.id ?? null,
			issues: approved?.issues ?? null,
			hasEnded: ended,
			outsideSchedule: !span.has(period),
			returnedAt,
			daysSinceReturn,
			returnIsStale:
				daysSinceReturn !== null && daysSinceReturn >= STALE_RETURN_DAYS,
		};
	});
}

/**
 * Unbroken runs of points that hold a value, so the renderer can draw one
 * polyline per run and leave the gaps empty. A run of length one is a lone
 * point and gets a marker instead of a line.
 */
export function curveSegments(
	points: readonly CurvePoint[],
	series: "planned" | "actual",
): { index: number; value: number }[][] {
	const key = series === "planned" ? "plannedScaled" : "actualScaled";
	const segments: { index: number; value: number }[][] = [];
	let current: { index: number; value: number }[] = [];

	points.forEach((point, index) => {
		const value = point[key];
		if (value === null) {
			if (current.length > 0) segments.push(current);
			current = [];
			return;
		}
		current.push({ index, value });
	});
	if (current.length > 0) segments.push(current);
	return segments;
}

/* ------------------------------------------------------------------ */
/* Summary and attention ordering                                      */
/* ------------------------------------------------------------------ */

/**
 * Why a project is at the top of the list. The General Manager opens the
 * portfolio to find problems, so the order is: TWD is owed something and has
 * not got it, then what it did get is behind, then projects with no record yet,
 * then the rest.
 *
 * `overdue` and `returned` are the two ways TWD is left waiting, and they sit
 * adjacent at the top — the difference between them is only which one is worse.
 * `overdue` leads because TWD holds NOTHING for that period: no figure, no
 * narrative, no submission. A returned report is silence too, but TWD has the
 * submission in hand, has read it, and has said what is wrong with it. Having
 * nothing beats having something unacceptable.
 *
 * That is a judgement, not a fact, and it is one number: swap the two values
 * below to rank unanswered returns first. Nothing else depends on the order.
 */
export type AttentionTier =
	| "overdue"
	| "returned"
	| "behind"
	| "no-data"
	| "on-track";

export const ATTENTION_TIER_ORDER: Record<AttentionTier, number> = {
	overdue: 0,
	returned: 1,
	behind: 2,
	"no-data": 3,
	"on-track": 4,
};

export type MonitoringSummary = {
	/** Latest period holding an approved figure. Null before the first approval. */
	latest: CurvePoint | null;
	/** Headline variance: the latest approved period against its own baseline. */
	variance: Variance | null;
	overduePeriods: Period[];
	pendingPeriods: Period[];
	returnedPeriods: Period[];
	approvedCount: number;
	/**
	 * Ended periods since the last approved one — the length of the silence.
	 * Null when the project has never had a period end.
	 */
	endedSinceLastApproved: number | null;
	/**
	 * The longest-waiting return that has still not been resubmitted, or null.
	 * This is what makes an unanswered correction rank and age instead of
	 * sitting quietly at the bottom of the portfolio wearing a badge.
	 */
	oldestReturn: { period: Period; returnedAt: Date; days: number } | null;
	/** Returns waiting `STALE_RETURN_DAYS` or longer. */
	staleReturnCount: number;
	tier: AttentionTier;
};

export function summariseCurve(points: readonly CurvePoint[]): MonitoringSummary {
	const approved = points.filter((point) => point.state === "APPROVED");
	const latest = approved.at(-1) ?? null;
	const overduePeriods = points
		.filter((point) => point.state === "OVERDUE")
		.map((point) => point.period);
	const pendingPeriods = points
		.filter((point) => point.state === "PENDING_REVIEW")
		.map((point) => point.period);
	const returnedPoints = points.filter((point) => point.state === "RETURNED");
	const returnedPeriods = returnedPoints.map((point) => point.period);

	/** Worst wait first: the one the GM should chase. */
	const oldestReturn =
		returnedPoints
			.filter((point) => point.returnedAt !== null)
			.sort((a, b) => (b.daysSinceReturn ?? 0) - (a.daysSinceReturn ?? 0))
			.map((point) => ({
				period: point.period,
				returnedAt: point.returnedAt as Date,
				days: point.daysSinceReturn ?? 0,
			}))[0] ?? null;

	const endedAfterLatest = points.filter(
		(point) =>
			point.hasEnded &&
			point.state !== "APPROVED" &&
			(latest === null || comparePeriods(point.period, latest.period) > 0),
	).length;

	const variance = latest?.variance ?? null;
	const tier: AttentionTier =
		overduePeriods.length > 0
			? "overdue"
			: returnedPeriods.length > 0
				? "returned"
				: variance && variance.scaled < 0
					? "behind"
					: approved.length === 0
						? "no-data"
						: "on-track";

	return {
		latest,
		variance,
		overduePeriods,
		pendingPeriods,
		returnedPeriods,
		approvedCount: approved.length,
		endedSinceLastApproved: endedAfterLatest,
		oldestReturn,
		staleReturnCount: returnedPoints.filter((point) => point.returnIsStale)
			.length,
		tier,
	};
}

/** What the portfolio sorts on. Kept structural so the comparator is testable. */
export type AttentionRow = {
	tier: AttentionTier;
	overdueCount: number;
	/** Days the longest unanswered return has been waiting. Null when none is. */
	returnAgeDays: number | null;
	/** Negative when behind. Null when there is nothing to compare. */
	varianceScaled: number | null;
	endedSinceLastApproved: number | null;
	targetCompletionDate: Date;
	name: string;
};

/**
 * Attention ordering: worst first. Within a tier, more overdue periods beat
 * fewer, a longer-unanswered return beats a fresher one, deeper shortfall beats
 * shallower, longer silence beats shorter, and an earlier deadline breaks the
 * remaining ties.
 *
 * Return age is compared inside every tier, not only the returned one: a
 * project that is both overdue AND sitting on an unanswered correction should
 * outrank one that is merely overdue by the same amount.
 */
export function compareAttention(a: AttentionRow, b: AttentionRow): number {
	const byTier = ATTENTION_TIER_ORDER[a.tier] - ATTENTION_TIER_ORDER[b.tier];
	if (byTier !== 0) return byTier;

	const byOverdue = b.overdueCount - a.overdueCount;
	if (byOverdue !== 0) return byOverdue;

	const byReturnAge = (b.returnAgeDays ?? -1) - (a.returnAgeDays ?? -1);
	if (byReturnAge !== 0) return byReturnAge;

	const aVariance = a.varianceScaled ?? 0;
	const bVariance = b.varianceScaled ?? 0;
	if (aVariance !== bVariance) return aVariance - bVariance;

	const bySilence =
		(b.endedSinceLastApproved ?? 0) - (a.endedSinceLastApproved ?? 0);
	if (bySilence !== 0) return bySilence;

	const byDeadline =
		a.targetCompletionDate.getTime() - b.targetCompletionDate.getTime();
	if (byDeadline !== 0) return byDeadline;

	return a.name.localeCompare(b.name);
}

/* ------------------------------------------------------------------ */
/* Schedule position (original vs revised dates)                       */
/* ------------------------------------------------------------------ */

/**
 * Where the project stands against one schedule.
 *
 * The planned baseline locks the moment a report exists (CLAUDE.md §4), so a
 * date revision does NOT produce a second planned curve — there is no revised
 * baseline to draw. What a revision does change is how much of the schedule has
 * been consumed, and that is the honest comparison the board asks for: "62%
 * built, 78% of the original schedule gone, 55% of the revised schedule gone".
 *
 * This is elapsed TIME, not planned accomplishment, and is labelled as such
 * everywhere it is rendered.
 *
 * The only division in this module: whole days elapsed over whole days in the
 * schedule, immediately rounded to the metric's own scale. Both operands are
 * small integers, so the result is exact at this magnitude; no reported figure
 * is involved.
 */
export type ScheduleLabel = "revised" | "original";

export type SchedulePosition = {
	which: ScheduleLabel;
	startDate: Date;
	targetCompletionDate: Date;
	/** Share of the schedule consumed, scaled, clamped to 0..100. */
	elapsedScaled: number;
	elapsedText: string;
	/** actual − elapsed, scaled. Null before any approved figure. */
	againstScaled: number | null;
	state: "ahead" | "on-plan" | "behind" | null;
	/** One sentence, e.g. "16.00% behind the original schedule". */
	text: string | null;
	/** The schedule ran out before the project finished. */
	isOverrun: boolean;
};

export function schedulePosition({
	which,
	startDate,
	targetCompletionDate,
	actualScaled,
	today = new Date(),
}: {
	which: ScheduleLabel;
	startDate: Date;
	targetCompletionDate: Date;
	actualScaled: number | null;
	today?: Date;
}): SchedulePosition {
	const totalDays = Math.max(
		1,
		Math.round(
			(targetCompletionDate.getTime() - startDate.getTime()) / MS_PER_DAY,
		),
	);
	const elapsedDays = Math.round(
		(today.getTime() - startDate.getTime()) / MS_PER_DAY,
	);
	const clampedDays = Math.min(Math.max(elapsedDays, 0), totalDays);
	const full = 100 * METRIC_SCALE;
	const elapsedScaled = Math.round((clampedDays * full) / totalDays);

	const againstScaled =
		actualScaled === null ? null : actualScaled - elapsedScaled;
	const state =
		againstScaled === null
			? null
			: againstScaled > 0
				? "ahead"
				: againstScaled < 0
					? "behind"
					: "on-plan";

	const unit = PRIMARY_METRIC.unit ?? "";
	const scheduleNoun = which === "revised" ? "revised schedule" : "original schedule";
	const text =
		againstScaled === null || state === null
			? null
			: state === "on-plan"
				? `Exactly level with the ${scheduleNoun}`
				: `${formatScaledMetric(Math.abs(againstScaled))}${unit} ${state} of the ${scheduleNoun}`;

	return {
		which,
		startDate,
		targetCompletionDate,
		elapsedScaled,
		elapsedText: formatScaledMetric(elapsedScaled),
		againstScaled,
		state,
		text,
		isOverrun: elapsedDays > totalDays,
	};
}
