/**
 * Who may retire a project, and who may put it back.
 *
 * These four functions are the ONLY place the right is decided — the action
 * guards with `PROJECT_LIFECYCLE_ROLES`, the registry row and the project page
 * render from the two predicates, and no file contains a literal role
 * comparison for archiving. That is the property worth pinning: if a future
 * change adds a second list, one of these assertions is what catches the drift
 * before it reaches a screen.
 */

import { describe, expect, it } from "vitest";

import {
	PROJECT_LIFECYCLE_ROLES,
	canArchiveProject,
	canChangeProjectLifecycle,
	canRestoreProject,
	isProjectReadOnly,
	readOnlyReason,
} from "@/lib/project-lifecycle";

const ALL_ROLES = ["ADMIN", "GM", "TWD_VIEWER", "SLW_SUBMITTER"] as const;
const ALL_STATUSES = ["ONGOING", "COMPLETED", "ARCHIVED"] as const;

describe("who may change a project's lifecycle", () => {
	it("is TWD's administrator, General Manager and Finance, and nobody else", () => {
		expect([...PROJECT_LIFECYCLE_ROLES].sort()).toEqual(["ADMIN", "FINANCE", "GM"]);
	});

	it("never admits a viewer or the monitored partner", () => {
		expect(canChangeProjectLifecycle("TWD_VIEWER")).toBe(false);
		// 🔴 The one that would be a cross-org failure: SLW is the party being
		// monitored, so it must never be able to retire the record of its own
		// work — with or without a UI control offering it.
		expect(canChangeProjectLifecycle("SLW_SUBMITTER")).toBe(false);
	});
});

describe("archive and restore are mutually exclusive", () => {
	it("offers exactly one of the two, for every role and status", () => {
		for (const role of ALL_ROLES) {
			for (const status of ALL_STATUSES) {
				const subject = { role, status };
				const archive = canArchiveProject(subject);
				const restore = canRestoreProject(subject);

				// Never both — a screen showing "Archive" and "Restore" on one row
				// would be offering a contradiction.
				expect(archive && restore).toBe(false);
				// And neither, exactly when the reader has no right at all.
				expect(archive || restore).toBe(canChangeProjectLifecycle(role));
			}
		}
	});

	it("archives only what is active and restores only what is archived", () => {
		expect(canArchiveProject({ role: "GM", status: "ONGOING" })).toBe(true);
		expect(canArchiveProject({ role: "GM", status: "COMPLETED" })).toBe(true);
		expect(canArchiveProject({ role: "GM", status: "ARCHIVED" })).toBe(false);

		expect(canRestoreProject({ role: "ADMIN", status: "ARCHIVED" })).toBe(true);
		expect(canRestoreProject({ role: "ADMIN", status: "ONGOING" })).toBe(false);
	});
});

describe("read-only projects", () => {
	it("lets only an ongoing project change", () => {
		expect(isProjectReadOnly("ONGOING")).toBe(false);
		expect(isProjectReadOnly("COMPLETED")).toBe(true);
		expect(isProjectReadOnly("ARCHIVED")).toBe(true);
	});

	it("tells the reader how to unlock it", () => {
		expect(readOnlyReason("ONGOING")).toBeNull();
		expect(readOnlyReason("COMPLETED")).toContain("Reopen it");
		expect(readOnlyReason("ARCHIVED")).toContain("Restore it");
	});
});
