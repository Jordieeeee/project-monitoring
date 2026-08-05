/**
 * What a progress report contains.
 *
 * ⚠ PROVISIONAL. The client has not supplied a sample of the accomplishment
 * report SLW currently sends (CLAUDE.md §8, questions 1 and 2). This file is
 * the single declaration of the reported fields: the form renders from it, the
 * server validates from it, and every screen labels values from it.
 *
 * Adding, removing or renaming a reported field = edit this file + write a
 * migration. Nothing else should need to change. If the primary metric turns
 * out to be a quantity (metres laid, connections made) rather than a cumulative
 * percentage, change `PRIMARY_METRIC` here first — see the change list in the
 * module 2 handover notes.
 *
 * Client-safe: no database, no secrets, no authorization.
 */

export type ReportFieldName =
	| "actualPercentage"
	| "workAccomplished"
	| "issues"
	| "remarks";

export type ReportFieldControl = "decimal" | "textarea";

export type ReportFieldDefinition = {
	name: ReportFieldName;
	label: string;
	control: ReportFieldControl;
	required: boolean;
	/** Shown next to the label. `null` when the value is not a measurement. */
	unit: string | null;
	hint?: string;
	placeholder?: string;
	/** decimal controls */
	min?: number;
	max?: number;
	decimals?: number;
	/** textarea controls */
	rows?: number;
	maxLength?: number;
	/**
	 * The one field compared against the project baseline. Exactly one field
	 * carries this. `comparesTo` names the ProjectTarget column it is measured
	 * against — the seam that changes if reporting becomes quantity-based.
	 */
	isPrimaryMetric?: true;
	comparesTo?: "plannedPercentage";
};

export const REPORT_FIELDS: readonly ReportFieldDefinition[] = [
	{
		name: "actualPercentage",
		label: "Actual accomplishment",
		control: "decimal",
		required: true,
		unit: "%",
		// "Cumulative" is the single most misread word on this form: it invites
		// the reader to enter the work done DURING the period. Say which one it
		// is, in the sentence, rather than trusting the word.
		hint: "How much of the whole project is finished as at the end of this period — the running total, not the work done during the period alone.",
		min: 0,
		max: 100,
		decimals: 2,
		isPrimaryMetric: true,
		comparesTo: "plannedPercentage",
	},
	{
		name: "workAccomplished",
		label: "Work accomplished",
		control: "textarea",
		required: true,
		unit: null,
		hint: "What was physically completed during this period.",
		placeholder:
			"e.g. Laid 420 m of 300mm HDPE along Brgy. Darasa; completed 3 tie-ins.",
		rows: 5,
		maxLength: 4000,
	},
	{
		name: "issues",
		label: "Issues encountered",
		control: "textarea",
		required: false,
		unit: null,
		hint: "Anything holding the work back — delays, obstructions, permits, weather. Leave blank if there were none.",
		rows: 4,
		maxLength: 4000,
	},
	{
		name: "remarks",
		label: "Remarks",
		control: "textarea",
		required: false,
		unit: null,
		hint: "Anything else TWD should know when reviewing this report. Optional.",
		rows: 3,
		maxLength: 4000,
	},
] as const;

export const REPORT_FIELD_MAP: Record<ReportFieldName, ReportFieldDefinition> =
	Object.fromEntries(REPORT_FIELDS.map((field) => [field.name, field])) as Record<
		ReportFieldName,
		ReportFieldDefinition
	>;

/** The field measured against the baseline. */
export const PRIMARY_METRIC: ReportFieldDefinition = REPORT_FIELDS.find(
	(field) => field.isPrimaryMetric,
) as ReportFieldDefinition;

/** Values as they travel between form, action and database: always strings. */
export type ReportFieldValues = Record<ReportFieldName, string>;

export const BLANK_REPORT_VALUES: ReportFieldValues = Object.fromEntries(
	REPORT_FIELDS.map((field) => [field.name, ""]),
) as ReportFieldValues;

/**
 * Read a stored report row into form values, field by field, from the
 * definitions — so a new field never needs a screen to be edited.
 * Decimal columns arrive as objects with `toString`; nulls become "".
 */
export function reportValuesFrom(
	row: Partial<Record<ReportFieldName, unknown>>,
): ReportFieldValues {
	return Object.fromEntries(
		REPORT_FIELDS.map((field) => {
			const value = row[field.name];
			return [field.name, value === null || value === undefined ? "" : String(value)];
		}),
	) as ReportFieldValues;
}

/** Render one stored value using its own definition. */
export function formatReportValue(
	field: ReportFieldDefinition,
	value: string | null | undefined,
): string {
	if (value === null || value === undefined || value.trim() === "") return "—";
	if (field.control !== "decimal") return value;
	const [whole = "0", fraction = ""] = value.split(".");
	const decimals = field.decimals ?? 0;
	const rendered =
		decimals === 0
			? whole
			: `${whole}.${fraction.slice(0, decimals).padEnd(decimals, "0")}`;
	return field.unit ? `${rendered}${field.unit}` : rendered;
}

/** Regex a decimal field's raw input must match, derived from its definition. */
export function decimalPattern(field: ReportFieldDefinition): RegExp {
	const digits = String(field.max ?? 999).length;
	const decimals = field.decimals ?? 0;
	return decimals === 0
		? new RegExp(`^\\d{1,${digits}}$`)
		: new RegExp(`^\\d{1,${digits}}(\\.\\d{1,${decimals}})?$`);
}

/**
 * Exact integer representation of a decimal field's value, scaled by its own
 * `decimals`, so comparisons never touch floating point.
 * "62.5" with decimals: 2 -> 6250.
 */
export function toScaledInteger(
	field: ReportFieldDefinition,
	raw: string,
): number | null {
	if (!decimalPattern(field).test(raw)) return null;
	const decimals = field.decimals ?? 0;
	const [whole, fraction = ""] = raw.split(".");
	const scale = 10 ** decimals;
	return Number(whole) * scale + Number(fraction.padEnd(decimals, "0") || "0");
}

/** Canonical storage form, e.g. "62.5" -> "62.50". */
export function normaliseDecimal(
	field: ReportFieldDefinition,
	raw: string,
): string {
	const decimals = field.decimals ?? 0;
	const [whole, fraction = ""] = raw.split(".");
	return decimals === 0
		? String(Number(whole))
		: `${Number(whole)}.${fraction.padEnd(decimals, "0").slice(0, decimals)}`;
}

/** Difference between two values of the primary metric, as a signed string. */
export function primaryMetricDelta(
	actual: string,
	planned: string,
): { text: string; state: "ahead" | "on-plan" | "behind" } | null {
	const a = toScaledInteger(PRIMARY_METRIC, actual);
	const p = toScaledInteger(PRIMARY_METRIC, planned);
	if (a === null || p === null) return null;

	const decimals = PRIMARY_METRIC.decimals ?? 0;
	const scale = 10 ** decimals;
	const delta = a - p;
	const absolute = Math.abs(delta);
	const magnitude =
		decimals === 0
			? String(absolute)
			: `${Math.floor(absolute / scale)}.${`${absolute % scale}`.padStart(decimals, "0")}`;
	const unit = PRIMARY_METRIC.unit ?? "";

	if (delta === 0) return { text: "Exactly on plan", state: "on-plan" };
	return delta > 0
		? { text: `${magnitude}${unit} ahead of plan`, state: "ahead" }
		: { text: `${magnitude}${unit} behind plan`, state: "behind" };
}
