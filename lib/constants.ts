import type {
	ProjectStatus,
	ReportStatus,
	ReviewActionType,
	UserRole,
} from "@prisma/client";

/** Plain-language role names. Enum values never reach the screen. */
export const ROLE_LABELS: Record<UserRole, string> = {
	ADMIN: "Administrator",
	FINANCE: "Finance",
	GM: "General Manager",
	TWD_VIEWER: "Historical viewer",
	SLW_SUBMITTER: "Historical SLW submitter",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
	ONGOING: "Ongoing",
	COMPLETED: "Completed",
	ARCHIVED: "Archived",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
	PUBLISHED: "Published",
	DRAFT: "Draft",
	SUBMITTED: "Submitted",
	RETURNED: "Returned",
	APPROVED: "Approved",
};

/** What each status means to the person reading it, in one line. */
export const REPORT_STATUS_MEANING: Record<ReportStatus, string> = {
	PUBLISHED: "Published by a TWD administrator. This is an immutable official update.",
	DRAFT: "Unpublished internal draft. Excluded from official progress.",
	SUBMITTED: "Historical submission awaiting a decision at cutover. Retained unchanged.",
	RETURNED: "Historical return for correction. Retained unchanged; Admin can create a new revision.",
	APPROVED: "Accepted by TWD. It is now part of the official record.",
};

/** What a review decision is called on screen. */
export const REVIEW_ACTION_LABELS: Record<ReviewActionType, string> = {
	APPROVE: "Approved",
	RETURN: "Returned for correction",
};

/** Audit actions written by the registry, submission and review modules. */
export const ACTIVITY_LABELS: Record<string, string> = {
	REPORT_PUBLISHED: "Progress update published",
	REPORT_REVISION_STARTED: "Progress correction started",
	DOCUMENT_PREVIEWED: "File viewed",
	DOCUMENT_DOWNLOADED: "File downloaded",
	DOCUMENT_METADATA_UPDATED: "File details updated",
	DOCUMENT_ACCESSED: "File viewed or downloaded",
	REPORT_DOCUMENT_LINKED: "Document linked to progress update",
	REPORT_DOCUMENT_UNLINKED: "Document unlinked from draft",
	DOCUMENT_UPDATED: "File details updated",
	DOCUMENT_UPLOADED: "File uploaded",
	DOCUMENT_REPLACED: "File replaced with a new version",
	DOCUMENT_DELETED: "File deleted",
	DOCUMENT_RESTORED: "File restored",
	PROJECT_COMPLETED: "Project completed",
	PROJECT_REOPENED: "Project reopened",
	MILESTONE_CREATED: "Milestone created",
	MILESTONE_UPDATED: "Milestone updated",
	PROJECT_CREATED: "Project created",
	PROJECT_UPDATED: "Project updated",
	PROJECT_ARCHIVED: "Project archived",
	PROJECT_RESTORED: "Project restored to the active registry",
	PROJECT_PURGED: "Project permanently deleted",
	REPORT_STARTED: "Report started",
	REPORT_DRAFTED: "Draft started",
	REPORT_DRAFT_SAVED: "Draft saved",
	REPORT_SUBMITTED: "Report submitted",
	REPORT_RESUBMITTED: "Report resubmitted",
	REPORT_APPROVED: "Report approved",
	REPORT_RETURNED: "Report returned for correction",
	ATTACHMENT_UPLOADED: "Supporting file attached",
	ATTACHMENT_REMOVED: "Supporting file removed",
	// Sign-in and passwords. Written against the account they concern, with
	// `entityType: "User"`. PASSWORD_RESET_REQUESTED is historical: it recorded
	// e-mailed reset links, which local sign-in replaced with reset codes.
	USER_SIGNED_IN: "Signed in",
	USER_SIGN_IN_FAILED: "Sign-in failed (wrong password)",
	PASSWORD_CHANGED: "Password changed",
	PASSWORD_RESET_REQUESTED: "Password reset link requested",
	PASSWORD_RESET_CODE_ISSUED: "Password reset code issued",
	PASSWORD_RESET_COMPLETED: "Password reset completed",
	// User provisioning. All carry `entityType: "User"` and name the TARGET in
	// `entityId`, with the acting administrator in `userId` — which is what
	// makes "who withdrew this person's access, and when" answerable.
	USER_INVITED: "Account invited",
	USER_INVITE_RESENT: "Invitation resent",
	USER_SETUP_CODE_ISSUED: "Setup code issued",
	USER_ACTIVATED: "Account activated",
	USER_DEACTIVATED: "Account deactivated",
	USER_REACTIVATED: "Account reactivated",
	USER_ROLE_CHANGED: "Role changed",
	USER_CREATED: "Account created",
	USER_UPDATED: "Account details changed",
	USER_REMOVED: "Account removed (records kept)",
	USER_DELETED: "Account deleted",
	// Written by hand on 2026-11-20 for accounts removed before Delete began
	// releasing usernames (details: from, to). Delete records the same in USER_REMOVED.
	USER_USERNAME_RELEASED: "Username freed for reuse",
	// Written once, by scripts/migrate-to-local.mjs, when the database left Supabase.
	DATABASE_MOVED_TO_LOCAL: "Database moved to the office server",
	// Written by the move to local sign-in when an account adopted the address
	// it actually signed in with (details: from, to).
	USER_EMAIL_ADOPTED: "Sign-in address adopted at migration",
	// Historical: written when creating a Supabase account half-failed. Local
	// sign-in has a single system, so nothing writes it any more.
	RECONCILIATION_REQUIRED: "Manual reconciliation required",
	// Repository maintenance (scripts/repository.mjs).
	DOCUMENT_INTEGRITY_FAILED: "File found missing or damaged",
	DOCUMENT_INTEGRITY_RESTORED: "File verified and available again",
	// Document descriptions and uploads (lib/server/documents/).
	DOCUMENT_DESCRIPTION_EDITED: "Document description edited",
	DOCUMENT_DESCRIPTION_REQUESTED: "Automatic description requested",
	DOCUMENT_DESCRIPTION_UNAVAILABLE: "Automatic description unavailable",
	DOCUMENT_IMPORTED: "Historical file imported",
	DOCUMENT_UPLOAD_ABANDONED: "Upload abandoned",
	DOCUMENT_UPLOAD_RECOVERED: "Interrupted upload recovered",
	DOCUMENT_STORAGE_MIGRATED: "File moved to office storage",
	PROJECT_DELETED: "Project moved to trash",
	PROJECT_RESTORED_FROM_TRASH: "Project restored from trash",
};

/**
 * The label for an audit action, never the raw enum. An action written by code
 * newer than this map used to reach the screen as `DOCUMENT_DESCRIPTION_UNAVAILABLE`;
 * it now reads "Document description unavailable" until it is given a proper label.
 */
export function activityLabel(action: string): string {
	const known = ACTIVITY_LABELS[action];
	if (known) return known;
	const words = action.toLowerCase().split("_").filter(Boolean).join(" ");
	return words ? words[0].toUpperCase() + words.slice(1) : action;
}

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

/**
 * The one limit on a project's description, for the New project form, the
 * drawer's editor and both server actions (they used to say 2,000 and 4,000,
 * so a description written in the drawer could never be pasted into a new
 * project). Raised to the larger, so no saved description became too long.
 */
export const PROJECT_DESCRIPTION_MAX = 4000;
