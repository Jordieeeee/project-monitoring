import type { ProjectStatus, UserRole } from "@prisma/client";

/**
 * WHO MAY MOVE A PROJECT IN OR OUT OF THE ACTIVE REGISTRY.
 *
 * Pure, client-safe: no database, no secrets, no throwing guard. The throwing
 * guard is `assertRole(user, ...PROJECT_LIFECYCLE_ROLES)` in the action, and
 * `lib/authz.ts` must never be imported from here — a `'use client'` file
 * reads these predicates to decide whether to render the control at all, and
 * `lib/__tests__/secret-containment.test.ts` fails if authorization code
 * reaches the browser bundle (CLAUDE.md §7.2).
 *
 * THIS LIST IS THE ONLY PLACE THE RIGHT IS DECIDED. There is no literal role
 * comparison for archiving anywhere else — not in the action, not in the
 * dialog, not in the registry row, not on the project page. That is the same
 * shape as `ROLE_ASSIGNMENT_MATRIX` in `lib/user-provisioning/policy.ts`, and
 * for the same reason: module 7 found a second list governing cross-org reach
 * and the two drifted the moment one was widened.
 *
 * 🟡 The GM is here by TWD's decision of 2026-09-10, on the same grounds as
 * their 2026-08-06 provisioning decision — the District's General Manager is
 * accountable for the register and had no way to retire a project without an
 * administrator. What was given up is that archiving is no longer separated
 * from approving: a GM can archive a project whose reports he approved.
 * `PROJECT_ARCHIVED` / `PROJECT_RESTORED` name the actor, so what remains is
 * detection, not prevention. To take it back, delete "GM" from this array —
 * nothing else changes.
 *
 * ADMIN is still the only role that REGISTERS a project or edits a baseline.
 * Archiving is reversible and destroys nothing; those two are not.
 */
export const PROJECT_LIFECYCLE_ROLES: readonly UserRole[] = ["ADMIN", "GM", "FINANCE"];

export function canChangeProjectLifecycle(role: UserRole): boolean {
	return PROJECT_LIFECYCLE_ROLES.includes(role);
}

/** Archiving takes an active project out of day-to-day monitoring. */
export function canArchiveProject(subject: {
	role: UserRole;
	status: ProjectStatus;
}): boolean {
	return (
		canChangeProjectLifecycle(subject.role) && subject.status !== "ARCHIVED"
	);
}

/** Restoring puts it back. Archiving is a door, not a one-way door. */
export function canRestoreProject(subject: {
	role: UserRole;
	status: ProjectStatus;
}): boolean {
	return (
		canChangeProjectLifecycle(subject.role) && subject.status === "ARCHIVED"
	);
}

/**
 * WHO MAY PERMANENTLY DELETE A PROJECT — the only place it is decided.
 *
 * 🔴 Unlike archiving, this cannot be undone: the project, every file version
 * (database rows and the bytes on disk) and its old progress reports are gone;
 * only a backup brings them back. Admin and GM by the user's decision of
 * 2026-11-22. FINANCE archives and restores but does not delete. Only an
 * ARCHIVED project can be deleted, so a project always passes through the
 * reversible step first. One `PROJECT_PURGED` audit row (which has no foreign
 * key to the project, so it survives) names the actor and what was removed.
 */
export const PROJECT_DELETE_ROLES: readonly UserRole[] = ["ADMIN", "GM"];

export function canDeleteProject(subject: {
	role: UserRole;
	status: ProjectStatus;
}): boolean {
	return PROJECT_DELETE_ROLES.includes(subject.role) && subject.status === "ARCHIVED";
}

/**
 * WHETHER A PROJECT'S CONTENT MAY CHANGE — the one place it is decided.
 *
 * Only an ONGOING project takes uploads, replacements, renames, file deletion
 * or restoration, and description edits. A COMPLETED project is a closed
 * record (the user's call, 2026-11-20): its files can be viewed and downloaded,
 * and changing anything means pressing Reopen first, which is audited. An
 * ARCHIVED project was already read-only. Lifecycle moves themselves — Reopen,
 * Archive, Restore — are not content changes and are not governed here.
 *
 * Every write action checks this inside its transaction, after locking the
 * project; the drawer reads it only to decide what to render.
 */
export function isProjectReadOnly(status: ProjectStatus): boolean {
	return status !== "ONGOING";
}

/** The sentence a refused write shows, or null when the project is writable. */
export function readOnlyReason(status: ProjectStatus): string | null {
	if (status === "COMPLETED") return "This project is completed. Reopen it before changing its files or description.";
	if (status === "ARCHIVED") return "This project is archived. Restore it before changing its files or description.";
	return null;
}
