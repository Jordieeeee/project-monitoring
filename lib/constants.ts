import type { ProjectStatus, ReportStatus, UserRole } from "@prisma/client";

/** Plain-language role names. Enum values never reach the screen. */
export const ROLE_LABELS: Record<UserRole, string> = {
	ADMIN: "Administrator",
	GM: "General Manager",
	TWD_VIEWER: "Viewer",
	SLW_SUBMITTER: "Submitter",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
	ONGOING: "Ongoing",
	COMPLETED: "Completed",
	ARCHIVED: "Archived",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
	DRAFT: "Draft",
	SUBMITTED: "Submitted",
	RETURNED: "Returned",
	APPROVED: "Approved",
};

/** What each status means to the person reading it, in one line. */
export const REPORT_STATUS_MEANING: Record<ReportStatus, string> = {
	DRAFT: "Not sent. Only your organisation can see this.",
	SUBMITTED: "With TWD for review. It can no longer be edited.",
	RETURNED: "TWD sent this back for correction. Fix it and resubmit.",
	APPROVED: "Accepted by TWD. It is now part of the official record.",
};

/** Audit actions written by the registry and the submission module. */
export const ACTIVITY_LABELS: Record<string, string> = {
	PROJECT_CREATED: "Project registered",
	PROJECT_UPDATED: "Project updated",
	PROJECT_ARCHIVED: "Project archived",
	REPORT_DRAFTED: "Draft started",
	REPORT_DRAFT_SAVED: "Draft saved",
	REPORT_SUBMITTED: "Report submitted",
	REPORT_RESUBMITTED: "Report resubmitted",
};

/** Field names as they appear in audit entries. */
export const PROJECT_FIELD_LABELS: Record<string, string> = {
	name: "Project name",
	location: "Location",
	contractor: "Contractor",
	budget: "Contract budget",
	startDate: "Start date",
	targetCompletionDate: "Target completion",
	baseline: "Planned baseline",
	status: "Status",
};

export const APP_NAME = "TWD Project Monitoring";
