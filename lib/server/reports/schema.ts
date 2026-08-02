import "server-only";

import {
	PRIMARY_METRIC,
	REPORT_FIELDS,
	type ReportFieldDefinition,
	type ReportFieldName,
	type ReportFieldValues,
	decimalPattern,
	normaliseDecimal,
	toScaledInteger,
} from "@/lib/report-fields";

/**
 * Report validation is generated from `lib/report-fields.ts`. Nothing here
 * names a reported field literally, so adding or removing one is an edit to
 * that file plus a migration — never a change to this module.
 */

export type ReportInput = {
	values: ReportFieldValues;
	isCorrection: boolean;
	correctionReason: string | null;
};

export type ParseFailure = {
	ok: false;
	formErrors: string[];
	fieldErrors: Record<string, string[]>;
};

export type ParseResult = { ok: true; data: ReportInput } | ParseFailure;

const MAX_CORRECTION_REASON = 1000;

function validateField(
	field: ReportFieldDefinition,
	raw: string,
	enforceRequired: boolean,
): { value: string; error?: string } {
	const trimmed = raw.trim();

	if (trimmed === "") {
		if (field.required && enforceRequired) {
			return { value: "", error: `${field.label} is required.` };
		}
		return { value: "" };
	}

	if (field.control === "decimal") {
		if (!decimalPattern(field).test(trimmed)) {
			const decimals = field.decimals ?? 0;
			return {
				value: trimmed,
				error:
					decimals === 0
						? `${field.label} must be a whole number.`
						: `${field.label} must be a number with up to ${decimals} decimal places.`,
			};
		}
		const scaled = toScaledInteger(field, trimmed);
		const scale = 10 ** (field.decimals ?? 0);
		if (scaled === null) {
			return { value: trimmed, error: `${field.label} is not a valid number.` };
		}
		if (field.min !== undefined && scaled < field.min * scale) {
			return {
				value: trimmed,
				error: `${field.label} cannot be less than ${field.min}${field.unit ?? ""}.`,
			};
		}
		if (field.max !== undefined && scaled > field.max * scale) {
			return {
				value: trimmed,
				error: `${field.label} cannot be more than ${field.max}${field.unit ?? ""}.`,
			};
		}
		return { value: normaliseDecimal(field, trimmed) };
	}

	if (field.maxLength && trimmed.length > field.maxLength) {
		return {
			value: trimmed,
			error: `${field.label} must be ${field.maxLength} characters or fewer.`,
		};
	}
	return { value: trimmed };
}

/**
 * Validate a report submission. Never throws on bad input.
 *
 * `enforceRequired` is false when saving a draft: a half-typed report must
 * always be savable, or the submitter loses work. Format and range rules still
 * apply, and everything is enforced again on submit.
 */
export function parseReportForm(
	formData: FormData,
	{ enforceRequired }: { enforceRequired: boolean },
): ParseResult {
	const values = {} as ReportFieldValues;
	const fieldErrors: Record<string, string[]> = {};

	for (const field of REPORT_FIELDS) {
		const raw = String(formData.get(field.name) ?? "");
		const result = validateField(field, raw, enforceRequired);
		values[field.name] = result.value;
		if (result.error) fieldErrors[field.name] = [result.error];
	}

	const isCorrection = formData.get("isCorrection") === "on";
	const correctionReason = String(formData.get("correctionReason") ?? "").trim();

	if (isCorrection && enforceRequired) {
		if (correctionReason === "") {
			fieldErrors.correctionReason = [
				"State why the figure is lower than the last approved period.",
			];
		} else if (correctionReason.length > MAX_CORRECTION_REASON) {
			fieldErrors.correctionReason = [
				`Reason must be ${MAX_CORRECTION_REASON} characters or fewer.`,
			];
		}
	}

	if (Object.keys(fieldErrors).length > 0) {
		return { ok: false, formErrors: [], fieldErrors };
	}

	return {
		ok: true,
		data: {
			values,
			isCorrection,
			correctionReason: isCorrection ? correctionReason : null,
		},
	};
}

/**
 * Physical accomplishment does not go backwards silently. Returns an error
 * message when the primary metric falls below the last approved period without
 * a declared correction.
 */
export function checkAgainstPreviousApproved({
	value,
	previous,
	isCorrection,
}: {
	value: string;
	previous: { period: string; value: string } | null;
	isCorrection: boolean;
}): string | null {
	if (!previous || isCorrection) return null;

	const current = toScaledInteger(PRIMARY_METRIC, value);
	const approved = toScaledInteger(PRIMARY_METRIC, previous.value);
	if (current === null || approved === null) return null;
	if (current >= approved) return null;

	const unit = PRIMARY_METRIC.unit ?? "";
	return `${PRIMARY_METRIC.label} is lower than the ${previous.value}${unit} already approved for an earlier period. Declare it as a correction and give a reason, or check the figure.`;
}

/** Field name the previous-approved rule reports against. */
export const PRIMARY_METRIC_FIELD: ReportFieldName = PRIMARY_METRIC.name;
