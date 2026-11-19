/**
 * The enforcement half of the provisioning policy.
 *
 * It is a separate module from `lib/user-provisioning/policy.ts` because that
 * one is client-safe and this one imports `lib/authz.ts`, which may never reach
 * a browser bundle (CLAUDE.md §7.2) — see the header of `../authz.ts`. The
 * decisions are asserted against the matrix in `policy.test.ts`; what is
 * asserted here is that a refusal THROWS rather than coming back as something
 * a caller could be invited to correct.
 */

import type { UserRole } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
	assertCanAdministerOrg,
	assertCanAssignRole,
	assertCanProvision,
	assertCanReadUserList,
	assertNotSelf,
	ProvisioningForbiddenError,
} from "../authz";

const EVERY_ROLE: UserRole[] = ["ADMIN", "GM", "FINANCE", "TWD_VIEWER", "SLW_SUBMITTER"];

/**
 * The roles the matrix grants nothing to. Since TWD's decision of 2026-08-06
 * the GM is NOT among them — it provisions on the same terms as ADMIN — so the
 * negative cases below are driven by these two.
 */
const NON_PROVISIONERS: UserRole[] = ["TWD_VIEWER", "SLW_SUBMITTER"];
const PROVISIONERS: UserRole[] = ["ADMIN", "GM"];

describe("the guards", () => {
	it("🔴 throw ProvisioningForbiddenError, not a field error", () => {
		// §6.1: a role outside the actor's permitted set is a 403-equivalent.
		// Answering it with "please choose a valid role" invites a retry at
		// something that is never going to be permitted, and turns the form into
		// a probe for what each role may do.
		expect(() => assertCanAssignRole({ role: "TWD_VIEWER" }, "ADMIN")).toThrow(
			ProvisioningForbiddenError,
		);
		expect(() => assertCanProvision({ role: "TWD_VIEWER" })).toThrow(
			ProvisioningForbiddenError,
		);
		expect(() => assertCanReadUserList({ role: "SLW_SUBMITTER" })).toThrow(
			ProvisioningForbiddenError,
		);
	});

	it("carries the same message as assertRole, so the two are indistinguishable", () => {
		expect(() => assertCanProvision({ role: "TWD_VIEWER" })).toThrow("Forbidden");
	});

	it("refuses every role the matrix does not permit, for every target role", () => {
		for (const actor of NON_PROVISIONERS) {
			for (const target of EVERY_ROLE) {
				expect(
					() => assertCanAssignRole({ role: actor }, target),
					`${actor} → ${target}`,
				).toThrow(ProvisioningForbiddenError);
			}
		}
	});

	it.each(PROVISIONERS)("permits what the matrix permits for %s", (actor) => {
		for (const target of ["ADMIN", "GM"] as UserRole[]) {
			expect(
				() => assertCanAssignRole({ role: actor }, target),
				target,
			).not.toThrow();
		}
		expect(() => assertCanProvision({ role: actor })).not.toThrow();
		expect(() => assertCanReadUserList({ role: actor })).not.toThrow();
	});

	/**
	 * 🔴 NO SELF-MODIFICATION.
	 *
	 * Without this an administrator can promote themselves past whatever the
	 * matrix says, or lock the District out of its own system with one mis-click
	 * and no independent witness in the audit trail.
	 */
	it("🔴 refuses to let an actor act on their own account", () => {
		expect(() => assertNotSelf("user-1", "user-1")).toThrow(
			ProvisioningForbiddenError,
		);
		expect(() => assertNotSelf("user-1", "user-2")).not.toThrow();
	});
});

describe("organisation enforcement", () => {
	it.each(PROVISIONERS)(
		"lets a TWD %s provision into South Luzon Water",
		(role) => {
			// Onboarding SLW's submitters is half of what this screen is for; an
			// actor pinned by `assertSameOrg` could never issue the accounts of the
			// organisation this system exists to monitor.
			expect(() =>
				assertCanAdministerOrg(
					{ role, orgId: "org-twd", orgType: "TWD" },
					{ orgId: "org-slw", orgType: "SLW" },
				),
			).toThrow(ProvisioningForbiddenError);
		},
	);

	it("refuses anyone who cannot provision at all", () => {
		for (const role of NON_PROVISIONERS) {
			expect(
				() =>
					assertCanAdministerOrg(
						{ role, orgId: "org-twd", orgType: "TWD" },
						{ orgId: "org-twd", orgType: "TWD" },
					),
				role,
			).toThrow(ProvisioningForbiddenError);
		}
	});
});
