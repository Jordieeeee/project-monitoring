import "server-only";

import { z } from "zod";

import { parsePesoInput } from "@/lib/money";
import {
	MAX_PERIODS_PER_PROJECT,
	type Period,
	comparePeriods,
	formatPeriod,
	generatePeriods,
	toUtcDate,
} from "@/lib/periods";

export type BaselineEntry = { period: Period; plannedPercentage: string };

export type ProjectInput = {
	name: string;
	location: string;
	contractor: string;
	/** Canonical decimal string, e.g. "1250000.00". Never a number. */
	budget: string;
	startDate: Date;
	targetCompletionDate: Date;
	/** null when the baseline is locked and was not part of the submission. */
	baseline: BaselineEntry[] | null;
};

export type ParseFailure = {
	ok: false;
	formErrors: string[];
	fieldErrors: Record<string, string[]>;
};

export type ParseResult = { ok: true; data: ProjectInput } | ParseFailure;

const PERCENTAGE_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;

/**
 * "62.5" -> 6250. Integer centi-percent, so ordering and range checks never
 * touch floating point.
 */
function toCentiPercent(raw: string): number | null {
	if (!PERCENTAGE_PATTERN.test(raw)) return null;
	const [whole, fraction = ""] = raw.split(".");
	return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function normalisePercentage(raw: string): string {
	const [whole, fraction = ""] = raw.split(".");
	return `${Number(whole)}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

const baselineEntrySchema = z.object({
	period: z.string().min(1),
	plannedPercentage: z.union([z.string(), z.number()]).transform(String),
});

const rawProjectSchema = z.object({
	name: z
		.string()
		.trim()
		.min(3, "Project name must be at least 3 characters.")
		.max(200, "Project name must be 200 characters or fewer."),
	location: z
		.string()
		.trim()
		.min(3, "Location is required (barangay or area).")
		.max(200, "Location must be 200 characters or fewer."),
	contractor: z
		.string()
		.trim()
		.min(2, "Contractor is required.")
		.max(200, "Contractor must be 200 characters or fewer."),
	budget: z.string(),
	startDate: z.string(),
	targetCompletionDate: z.string(),
	/** JSON array from the baseline editor; "" when the baseline is locked. */
	baseline: z.string(),
});

/**
 * `withBaseline: false` is used when progress reports already exist: the
 * baseline is the comparison basis for those reports and is not accepted at
 * all, not merely ignored.
 */
function buildProjectSchema(withBaseline: boolean) {
	return rawProjectSchema
		.superRefine((raw, ctx) => {
			const budget = parsePesoInput(raw.budget);
			if (!budget.ok) {
				ctx.addIssue({
					code: "custom",
					path: ["budget"],
					message: budget.error,
				});
			}

			const startDate = toUtcDate(raw.startDate);
			const targetCompletionDate = toUtcDate(raw.targetCompletionDate);
			if (!startDate) {
				ctx.addIssue({
					code: "custom",
					path: ["startDate"],
					message: "Enter a valid start date.",
				});
			}
			if (!targetCompletionDate) {
				ctx.addIssue({
					code: "custom",
					path: ["targetCompletionDate"],
					message: "Enter a valid target completion date.",
				});
			}
			if (
				startDate &&
				targetCompletionDate &&
				targetCompletionDate.getTime() <= startDate.getTime()
			) {
				ctx.addIssue({
					code: "custom",
					path: ["targetCompletionDate"],
					message: "Target completion must be after the start date.",
				});
			}

			if (!withBaseline) {
				if (raw.baseline.trim() !== "" && raw.baseline.trim() !== "[]") {
					ctx.addIssue({
						code: "custom",
						path: ["baseline"],
						message:
							"The planned baseline is locked because progress reports exist. It cannot be changed.",
					});
				}
				return;
			}

			let parsedBaseline: unknown;
			try {
				parsedBaseline = JSON.parse(raw.baseline);
			} catch {
				ctx.addIssue({
					code: "custom",
					path: ["baseline"],
					message: "The planned baseline could not be read. Re-enter it.",
				});
				return;
			}

			const entries = z.array(baselineEntrySchema).safeParse(parsedBaseline);
			if (!entries.success) {
				ctx.addIssue({
					code: "custom",
					path: ["baseline"],
					message: "The planned baseline could not be read. Re-enter it.",
				});
				return;
			}

			const baseline = entries.data;
			if (baseline.length === 0) {
				ctx.addIssue({
					code: "custom",
					path: ["baseline"],
					message: "Set a planned accomplishment for every reporting period.",
				});
				return;
			}
			if (baseline.length > MAX_PERIODS_PER_PROJECT) {
				ctx.addIssue({
					code: "custom",
					path: ["baseline"],
					message: `A project cannot span more than ${MAX_PERIODS_PER_PROJECT} reporting periods.`,
				});
				return;
			}

			// The baseline must cover exactly the periods implied by the dates —
			// no gaps, no extras, no duplicates.
			if (startDate && targetCompletionDate) {
				const expected = generatePeriods(startDate, targetCompletionDate);
				const actual = [...baseline]
					.map((entry) => entry.period)
					.sort(comparePeriods);
				const mismatch =
					expected.length !== actual.length ||
					expected.some((period, index) => period !== actual[index]);
				if (mismatch) {
					ctx.addIssue({
						code: "custom",
						path: ["baseline"],
						message:
							"The baseline periods no longer match the project dates. Review the schedule below.",
					});
					return;
				}
			}

			const ordered = [...baseline].sort((a, b) =>
				comparePeriods(a.period, b.period),
			);
			let previous: { period: Period; value: number } | null = null;
			for (const entry of ordered) {
				const value = toCentiPercent(entry.plannedPercentage);
				if (value === null) {
					ctx.addIssue({
						code: "custom",
						path: ["baseline"],
						message: `${formatPeriod(entry.period)}: enter a percentage between 0 and 100 (up to 2 decimals).`,
					});
					return;
				}
				if (value > 10000) {
					ctx.addIssue({
						code: "custom",
						path: ["baseline"],
						message: `${formatPeriod(entry.period)}: planned accomplishment cannot exceed 100%.`,
					});
					return;
				}
				if (previous && value < previous.value) {
					ctx.addIssue({
						code: "custom",
						path: ["baseline"],
						message: `${formatPeriod(entry.period)} is lower than ${formatPeriod(previous.period)}. Cumulative accomplishment cannot go down.`,
					});
					return;
				}
				previous = { period: entry.period, value };
			}
		})
		.transform((raw): ProjectInput => {
			const budget = parsePesoInput(raw.budget);
			const baseline = withBaseline
				? z
						.array(baselineEntrySchema)
						.parse(JSON.parse(raw.baseline))
						.map((entry) => ({
							period: entry.period,
							plannedPercentage: normalisePercentage(entry.plannedPercentage),
						}))
						.sort((a, b) => comparePeriods(a.period, b.period))
				: null;

			return {
				name: raw.name.trim(),
				location: raw.location.trim(),
				contractor: raw.contractor.trim(),
				budget: budget.ok ? budget.value : "0.00",
				startDate: toUtcDate(raw.startDate) as Date,
				targetCompletionDate: toUtcDate(raw.targetCompletionDate) as Date,
				baseline,
			};
		});
}

const schemaWithBaseline = buildProjectSchema(true);
const schemaWithoutBaseline = buildProjectSchema(false);

/**
 * Validate a project create/edit submission. Never throws on bad input.
 * `withBaseline` is decided by the server from the database, never by the form.
 */
export function parseProjectForm(
	formData: FormData,
	{ withBaseline }: { withBaseline: boolean },
): ParseResult {
	const schema = withBaseline ? schemaWithBaseline : schemaWithoutBaseline;
	const result = schema.safeParse({
		name: formData.get("name") ?? "",
		location: formData.get("location") ?? "",
		contractor: formData.get("contractor") ?? "",
		budget: formData.get("budget") ?? "",
		startDate: formData.get("startDate") ?? "",
		targetCompletionDate: formData.get("targetCompletionDate") ?? "",
		baseline: formData.get("baseline") ?? "",
	});

	if (result.success) return { ok: true, data: result.data };

	const flattened = z.flattenError(result.error);
	return {
		ok: false,
		formErrors: flattened.formErrors,
		fieldErrors: flattened.fieldErrors as Record<string, string[]>,
	};
}

export { normalisePercentage, toCentiPercent };
