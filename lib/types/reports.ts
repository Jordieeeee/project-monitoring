import type { ReportFieldValues } from "@/lib/report-fields";

/**
 * Progress report shapes shared by server actions and client forms.
 * No database, no secrets, no authorization.
 */

export { EMPTY_ACTION_STATE, type ActionState } from "./forms";

/** Everything the report form is seeded with. */
export type ReportFormValues = ReportFieldValues & {
	isCorrection: boolean;
	correctionReason: string;
};

/** Read-only context the form displays but never submits. */
export type ReportFormContext = {
	projectId: string;
	projectName: string;
	period: string;
	/** The baseline figure for this period, as a decimal string. */
	planned: string | null;
	/**
	 * Highest approved figure from an earlier period, if any. Reporting below
	 * it requires a declared correction.
	 */
	previousApproved: { period: string; value: string } | null;
	/** True when a TWD administrator is encoding on SLW's behalf. */
	encodedOnBehalf: boolean;
	/** The GM's comment when this report was returned. */
	returnComment: { comment: string; actedBy: string; actedAt: Date } | null;
};
