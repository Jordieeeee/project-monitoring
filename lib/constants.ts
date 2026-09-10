import type {
	ProjectStatus,
	ReportStatus,
	ReviewActionType,
	UserRole,
} from "@prisma/client";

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

/** What a review decision is called on screen. */
export const REVIEW_ACTION_LABELS: Record<ReviewActionType, string> = {
	APPROVE: "Approved",
	RETURN: "Returned for correction",
};

/** Audit actions written by the registry, submission and review modules. */
export const ACTIVITY_LABELS: Record<string, string> = {
	PROJECT_CREATED: "Project registered",
	PROJECT_UPDATED: "Project updated",
	PROJECT_ARCHIVED: "Project archived",
	PROJECT_RESTORED: "Project restored to the active registry",
	REPORT_STARTED: "Report started",
	REPORT_DRAFTED: "Draft started",
	REPORT_DRAFT_SAVED: "Draft saved",
	REPORT_SUBMITTED: "Report submitted",
	REPORT_RESUBMITTED: "Report resubmitted",
	REPORT_APPROVED: "Report approved",
	REPORT_RETURNED: "Report returned for correction",
	ATTACHMENT_UPLOADED: "Supporting file attached",
	ATTACHMENT_REMOVED: "Supporting file removed",
	// Recovery. Both are written against the account they concern, with
	// `entityType: "User"` — the first is the moment a link capable of taking
	// the account over entered an inbox, the second the moment it was used.
	PASSWORD_RESET_REQUESTED: "Password reset link requested",
	PASSWORD_RESET_COMPLETED: "Password reset completed",
	// User provisioning. All carry `entityType: "User"` and name the TARGET in
	// `entityId`, with the acting administrator in `userId` — which is what
	// makes "who withdrew this person's access, and when" answerable.
	USER_INVITED: "Account invited",
	USER_INVITE_RESENT: "Invitation resent",
	USER_ACTIVATED: "Account activated",
	USER_DEACTIVATED: "Account deactivated",
	USER_REACTIVATED: "Account reactivated",
	USER_ROLE_CHANGED: "Role changed",
	/*
	  🔴 NOT AN ORDINARY EVENT. Written only when creating an account failed AND
	  the compensating delete of the half-created Supabase user also failed,
	  leaving an auth account this system has no row for. The details carry the
	  orphaned UUID. It needs a human in the Supabase dashboard.
	*/
	RECONCILIATION_REQUIRED: "Manual reconciliation required",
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
