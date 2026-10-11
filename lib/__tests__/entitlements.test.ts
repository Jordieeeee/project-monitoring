import { describe, expect, it } from "vitest";

import { ENTITLEMENTS } from "@/lib/entitlements";
import { canReadUserList } from "@/lib/user-provisioning/policy";
import type { UserRole } from "@prisma/client";

const ROLES: UserRole[] = ["SLW_SUBMITTER", "GM", "ADMIN", "TWD_VIEWER"];

describe("ENTITLEMENTS", () => {
	it("retains historical role explanations without granting access", () => {
		for (const role of ROLES) {
			const entry = ENTITLEMENTS[role];
			expect(entry, role).toBeDefined();
			expect(entry.summary.length, role).toBeGreaterThan(0);
			if (role === "GM" || role === "ADMIN") expect(entry.can.length, role).toBeGreaterThan(0);
			else expect(entry.can).toEqual([]);
			// "You cannot" is the half people actually need. A role with an empty
			// list would be a role whose limits nobody has written down.
			expect(entry.cannot.length, role).toBeGreaterThan(0);
		}
	});

	/*
	  🔴 THE ONE CLAIM ON THAT SCREEN THAT IS POLICY RATHER THAN COPY.
	  "Issue and manage accounts" is decided by ROLE_ASSIGNMENT_MATRIX through
	  `canReadUserList`, and widening that matrix again — as TWD already did once
	  for the GM — must not leave this page telling somebody they cannot do
	  something the system will now let them do. Everything else in ENTITLEMENTS
	  is prose; this line is pinned.
	*/
	it("promises account administration to exactly the roles the matrix allows it to", () => {
		for (const role of ROLES) {
			const mentionsAccounts = ENTITLEMENTS[role].can.some((line) =>
				/issue and manage authorized GM and Admin accounts/i.test(line),
			);
			expect(mentionsAccounts, role).toBe(canReadUserList(role));
		}
	});

	it("never promises in one column what it forbids in the other", () => {
		for (const role of ROLES) {
			const { can, cannot } = ENTITLEMENTS[role];
			for (const line of can) expect(cannot).not.toContain(line);
		}
	});
});
