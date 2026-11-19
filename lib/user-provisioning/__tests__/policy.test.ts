/**
 * The provisioning policy, on its own.
 *
 * These are the rules the whole module reads from, so they are asserted here
 * against the map rather than through five server actions — a test that has to
 * stand up a database to find out whether a GM may invite an administrator is
 * testing the database.
 */

import type { UserRole } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
	assignableRoles,
	canAdministerOrgType,
	canAssignRole,
	canProvision,
	canReadUserList,
	checkResendAllowed,
	daysSince,
	isInviteStale,
	MAX_RESENDS_PER_HOUR,
	ORG_TYPE_FOR_ROLE,
	reachesOtherOrgTypes,
	RESEND_COOLDOWN_SECONDS,
	resendRefusalMessage,
	ROLE_ASSIGNMENT_MATRIX,
	STALE_INVITE_DAYS,
	USER_STATUS_LABELS,
	USER_STATUS_MEANING,
} from "../policy";

const EVERY_ROLE: UserRole[] = ["ADMIN", "GM", "FINANCE", "TWD_VIEWER", "SLW_SUBMITTER"];

/* =============================================================================
   THE MATRIX
   ========================================================================== */

describe("ROLE_ASSIGNMENT_MATRIX", () => {
	it("covers every role in the enum, with no gaps", () => {
		// A missing key would make `assignableRoles` return undefined and every
		// derived check silently fall through.
		for (const role of EVERY_ROLE) {
			expect(ROLE_ASSIGNMENT_MATRIX[role], role).toBeDefined();
		}
		expect(Object.keys(ROLE_ASSIGNMENT_MATRIX).sort()).toEqual(
			[...EVERY_ROLE].sort(),
		);
	});

	it("lets ADMIN assign every role", () => {
		for (const role of EVERY_ROLE) {
			expect(canAssignRole("ADMIN", role), role).toBe(role === "ADMIN" || role === "GM" || role === "FINANCE");
		}
	});

	/**
	 * TWD's decision of 2026-08-06: the General Manager provisions on the same
	 * terms as the Administrator.
	 *
	 * 🟡 THIS TEST REPLACED ITS OWN OPPOSITE, and the note is left deliberately.
	 * It used to assert that the GM could assign nothing, on separation-of-duties
	 * grounds — a GM who can issue an `SLW_SUBMITTER` can file a report through
	 * it and approve that report as GM. That control no longer exists; what
	 * remains is the audit trail, which records the actor on every step. If the
	 * District's auditors ever ask for prevention rather than detection, the
	 * change is `GM: []` in the matrix and this test flips back.
	 */
	it("lets the GM assign every role, exactly as ADMIN does", () => {
		expect([...assignableRoles("GM")].sort()).toEqual(
			[...assignableRoles("ADMIN")].sort(),
		);
		for (const role of EVERY_ROLE) {
			expect(canAssignRole("GM", role), role).toBe(role === "ADMIN" || role === "GM" || role === "FINANCE");
		}
		expect(canProvision("GM")).toBe(true);
	});

	// TWD's decision of 2026-11-19: Finance has the same rights as ADMIN.
	it("lets Finance assign every role, exactly as ADMIN does", () => {
		expect([...assignableRoles("FINANCE")].sort()).toEqual([...assignableRoles("ADMIN")].sort());
		expect(canProvision("FINANCE")).toBe(true);
	});

	it("lets neither viewer nor submitter assign anything", () => {
		for (const actor of ["TWD_VIEWER", "SLW_SUBMITTER"] as UserRole[]) {
			expect(assignableRoles(actor), actor).toEqual([]);
			expect(canProvision(actor), actor).toBe(false);
		}
	});

	it("opens the register to both provisioning roles and to nobody else", () => {
		expect(canReadUserList("GM")).toBe(true);
		expect(canReadUserList("ADMIN")).toBe(true);
		// A viewer reads the approved RECORD, not the list of who may write to
		// it; an SLW submitter sees only their own organisation's data.
		expect(canReadUserList("TWD_VIEWER")).toBe(false);
		expect(canReadUserList("SLW_SUBMITTER")).toBe(false);
	});
});

/* =============================================================================
   ORGANISATIONS
   ========================================================================== */

describe("organisation policy", () => {
	it("pairs each role to exactly one kind of organisation", () => {
		expect(ORG_TYPE_FOR_ROLE.ADMIN).toBe("TWD");
		expect(ORG_TYPE_FOR_ROLE.GM).toBe("TWD");
		expect(ORG_TYPE_FOR_ROLE.TWD_VIEWER).toBe("TWD");
		// The one role that lives outside the District.
		expect(ORG_TYPE_FOR_ROLE.SLW_SUBMITTER).toBe("SLW");
	});

	it.each(["ADMIN", "GM"] as UserRole[])(
		"lets a TWD %s provision into South Luzon Water",
		(role) => {
			// Onboarding SLW's submitters is half of what this screen is for; an
			// actor held to `assertSameOrg` could never issue the accounts of the
			// organisation this system exists to monitor.
			expect(canAdministerOrgType({ role, orgType: "TWD" }, "SLW")).toBe(false);
			expect(canAdministerOrgType({ role, orgType: "TWD" }, "TWD")).toBe(true);
		},
	);

	it("refuses anyone who cannot provision at all", () => {
		for (const role of ["TWD_VIEWER", "SLW_SUBMITTER"] as UserRole[]) {
			expect(canAdministerOrgType({ role, orgType: "TWD" }, "TWD"), role).toBe(
				false,
			);
			expect(canAdministerOrgType({ role, orgType: "SLW" }, "SLW"), role).toBe(
				false,
			);
		}
	});

	/**
	 * 🔴 CROSS-ORGANISATION REACH IS DERIVED FROM THE MATRIX, NOT FROM A SECOND
	 * LIST — and this test is what keeps it that way.
	 *
	 * The previous implementation kept a hand-maintained `CROSS_ORG_PROVISIONERS`
	 * array. Granting the GM provisioning rights in the matrix would have left
	 * them unable to invite an SLW submitter until somebody remembered to edit
	 * that array too — a silent, one-list-out-of-two failure. The rule is now
	 * "you may reach an org type exactly when you can assign a role that lives
	 * there", so the two can no longer disagree.
	 */
	it("🔴 derives org reach from the assignable roles rather than a second list", () => {
		// Every role an actor may assign implies reach into that role's org type.
		for (const actor of EVERY_ROLE) {
			for (const target of assignableRoles(actor)) {
				expect(
					canAdministerOrgType(
						{ role: actor, orgType: ORG_TYPE_FOR_ROLE[actor] },
						ORG_TYPE_FOR_ROLE[target],
					),
					`${actor} → ${target}`,
				).toBe(true);
			}
		}
	});

	it("reports which actors reach past their own kind of organisation", () => {
		// Both provisioning roles are TWD and can assign the one SLW role.
		expect(reachesOtherOrgTypes("ADMIN")).toBe(false);
		expect(reachesOtherOrgTypes("GM")).toBe(false);
		// A role that can assign nothing reaches nothing, so it stays pinned to
		// its own organisation row by `assertCanAdministerOrg`.
		expect(reachesOtherOrgTypes("TWD_VIEWER")).toBe(false);
		expect(reachesOtherOrgTypes("SLW_SUBMITTER")).toBe(false);
	});
});

/* =============================================================================
   STATUS AND STALE INVITES
   ========================================================================== */

describe("account status", () => {
	it("gives every status a plain-language label and meaning", () => {
		for (const status of [
			"PENDING_ACTIVATION",
			"ACTIVE",
			"DEACTIVATED",
		] as const) {
			expect(USER_STATUS_LABELS[status], status).toBeTruthy();
			expect(USER_STATUS_MEANING[status], status).toBeTruthy();
			// The enum value itself never reaches a screen.
			expect(USER_STATUS_LABELS[status]).not.toBe(status);
		}
	});

	it("counts whole days since an event", () => {
		const now = new Date("2026-08-06T10:00:00Z");
		expect(daysSince(new Date("2026-08-06T09:00:00Z"), now)).toBe(0);
		expect(daysSince(new Date("2026-08-05T09:00:00Z"), now)).toBe(1);
		expect(daysSince(new Date("2026-07-30T10:00:00Z"), now)).toBe(7);
	});

	/**
	 * 🔴 Stale invites are invisible without this: a PENDING_ACTIVATION row
	 * looks identical on day one and on day forty, and an invitation that
	 * landed in a spam folder is the commonest way a new officer never gets
	 * into the system.
	 */
	it("flags an invitation that has been outstanding too long", () => {
		const now = new Date("2026-08-06T10:00:00Z");
		expect(isInviteStale(null, now)).toBe(false);
		expect(isInviteStale(new Date("2026-08-05T10:00:00Z"), now)).toBe(false);
		expect(
			isInviteStale(
				new Date(now.getTime() - STALE_INVITE_DAYS * 86_400_000),
				now,
			),
		).toBe(true);
	});
});

/* =============================================================================
   RESEND THROTTLE
   ========================================================================== */

describe("resend throttle", () => {
	const now = new Date("2026-08-06T10:00:00Z");

	it("allows a first send with no history", () => {
		expect(checkResendAllowed(null, 0, now)).toEqual({ allowed: true });
	});

	it("🔴 refuses a resend inside the cooldown, and says how long is left", () => {
		const justNow = new Date(now.getTime() - 10_000);
		const verdict = checkResendAllowed(justNow, 1, now);

		expect(verdict).toEqual({
			allowed: false,
			reason: "cooldown",
			secondsRemaining: RESEND_COOLDOWN_SECONDS - 10,
		});
		expect(resendRefusalMessage(verdict)).toContain("50 seconds");
	});

	it("allows it again once the cooldown has passed", () => {
		const before = new Date(now.getTime() - (RESEND_COOLDOWN_SECONDS + 1) * 1000);
		expect(checkResendAllowed(before, 1, now)).toEqual({ allowed: true });
	});

	/**
	 * The hourly cap bounds how many live codes one account can accumulate in
	 * an hour; each issue revokes the last, so a burst usually means the person
	 * never received or could not use the most recent one.
	 */
	it("🔴 refuses once the hourly cap is reached, whatever the cooldown says", () => {
		const longAgo = new Date(now.getTime() - 30 * 60 * 1000);
		const verdict = checkResendAllowed(longAgo, MAX_RESENDS_PER_HOUR, now);

		expect(verdict).toEqual({ allowed: false, reason: "hourly_cap" });
		// The message points at checking with the person, not at waiting — five
		// codes in an hour means the last one went astray, not that time is short.
		expect(resendRefusalMessage(verdict)).toContain("Check with the person");
	});

	it("says nothing when the send is allowed", () => {
		expect(resendRefusalMessage({ allowed: true })).toBeNull();
	});

	it("uses a singular second at one", () => {
		const verdict = checkResendAllowed(
			new Date(now.getTime() - (RESEND_COOLDOWN_SECONDS - 1) * 1000),
			1,
			now,
		);
		expect(resendRefusalMessage(verdict)).toContain("1 second ");
	});
});
