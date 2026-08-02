/**
 * Project registry shapes shared by server actions and client forms.
 * No database, no secrets, no authorization — safe to import from either side.
 */

// Defined once in ./forms; re-exported so project screens keep one import.
export { EMPTY_ACTION_STATE, type ActionState } from "./forms";

export type BaselineRow = {
	period: string;
	plannedPercentage: string;
};

/** Values a project form is seeded with, in the exact shape the inputs use. */
export type ProjectFormValues = {
	name: string;
	location: string;
	contractor: string;
	/** Plain decimal string, e.g. "1250000.00". */
	budget: string;
	/** "YYYY-MM-DD" for <input type="date">. */
	startDate: string;
	targetCompletionDate: string;
	baseline: BaselineRow[];
};

export const BLANK_PROJECT_FORM: ProjectFormValues = {
	name: "",
	location: "",
	contractor: "",
	budget: "",
	startDate: "",
	targetCompletionDate: "",
	baseline: [],
};
