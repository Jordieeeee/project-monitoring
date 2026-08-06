/**
 * WHO MAY ISSUE AN ACCOUNT, AND TO WHOM.
 *
 * Pure and client-safe — no database, no Supabase, no secrets — in the shape
 * `lib/report-fields.ts` and `lib/periods.ts` already established: an
 * unconfirmed client requirement is quarantined in ONE module so that changing
 * TWD's mind later is a change to a map rather than a hunt through actions,
 * queries and menus.
 *
 * 🔴 EVERY AUTHORIZATION DECISION IN THIS MODULE READS FROM
 * `ROLE_ASSIGNMENT_MATRIX`. There is deliberately no literal role comparison
 * for provisioning rights anywhere else — not in `lib/server/users/actions.ts`,
 * not in the row-action menu, not in the invite dialog. The dropdown's options
 * and the server's rejection come from the same call, which is what makes "the
 * UI did not offer it" and "the server refused it" the same rule rather than
 * two rules that agree today.
 */

import type { OrgType, UserRole, UserStatus } from "@prisma/client";

/*
  🔴 THIS MODULE IS CLIENT-SAFE AND MUST STAY THAT WAY. The invite dialog reads
  `ORG_TYPE_FOR_ROLE` and the row menu reads the matrix, so this file ends up in
  the browser bundle — which means it may not import `lib/authz.ts`, `lib/prisma`
  or anything holding a secret (CLAUDE.md §7.2).

  An earlier revision imported `assertSameOrg` here to keep one definition of
  "same organisation", and a static test caught it reaching a client component.
  The ENFORCEMENT half therefore lives in `lib/server/users/authz.ts`, which is
  `server-only` and does route through `assertSameOrg`. The decisions stay here,
  as booleans; only the throwing lives there. Both halves read the same matrix,
  so there is still exactly one policy.
*/

/* =============================================================================
   THE MATRIX
   ========================================================================== */

/**
 * Which roles each actor role may CREATE or ASSIGN.
 *
 * **THE GENERAL MANAGER HAS THE SAME PROVISIONING RIGHTS AS THE ADMINISTRATOR.**
 * TWD decided this on 2026-08-06; it is the client's call and it is recorded
 * here rather than argued with. What follows is the consequence, written down
 * because whoever reads this next is entitled to know what the system now
 * allows and what is left holding the line.
 *
 * 🟡 THE SEPARATION OF DUTIES THIS USED TO ENFORCE IS GONE, AND THE AUDIT TRAIL
 * IS NOW THE ONLY CONTROL IN ITS PLACE.
 *
 * The GM is this system's approving authority (CLAUDE.md §2–§3): approval is
 * what turns a figure into TWD's official record. A GM can now issue an
 * `SLW_SUBMITTER` account, file an accomplishment report through it, and
 * approve that report as GM — one person completing a transaction end to end
 * with no second pair of eyes. `assertNotSelf` still forbids self-promotion,
 * but a GM may invite a second `ADMIN` at an address they control, which
 * reaches the same place by one extra step.
 *
 * What remains: every one of those steps writes an `ActivityLog` row naming the
 * actor, the target and the time (`USER_INVITED`, `USER_ROLE_CHANGED`,
 * `REPORT_SUBMITTED`, `REPORT_APPROVED`). The pattern is therefore detectable
 * after the fact rather than prevented before it. If TWD's auditors ever ask
 * for prevention rather than detection, the edit is `GM: []` here — and
 * nothing else, see below.
 *
 * 🔴 THIS MAP IS THE ONLY PLACE PROVISIONING RIGHTS ARE DECIDED, AND THAT IS
 * NOW LITERALLY TRUE RATHER THAN NEARLY TRUE. An earlier revision kept a second
 * list, `CROSS_ORG_PROVISIONERS`, naming who could provision outside their own
 * organisation — so opening the matrix to the GM would ALSO have required
 * editing that list, and a GM would otherwise have been unable to invite the
 * SLW submitters that are half the point. Cross-organisation reach is now
 * DERIVED from this map and `ORG_TYPE_FOR_ROLE` (see `reachesOtherOrgTypes`),
 * so there is one edit and no second list to forget.
 *
 * `TWD_VIEWER` and `SLW_SUBMITTER` stay empty for the obvious reason: a
 * read-only role and an external contractor's submitter have no business
 * minting accounts in a government system of record.
 */
export const ROLE_ASSIGNMENT_MATRIX: Record<UserRole, readonly UserRole[]> = {
	ADMIN: ["ADMIN", "GM", "TWD_VIEWER", "SLW_SUBMITTER"],
	GM: ["ADMIN", "GM", "TWD_VIEWER", "SLW_SUBMITTER"],
	TWD_VIEWER: [],
	SLW_SUBMITTER: [],
} as const;

/**
 * Roles that may READ the user list without being able to change it.
 *
 * Empty today, because both roles that can read the register can also write to
 * it. It is kept rather than deleted because read and write are genuinely
 * different questions, and folding them together is how a "can view" quietly
 * grows into a "can act" the next time the matrix is narrowed: put `GM` back to
 * `[]` above and this list is what keeps the approving authority's visibility
 * of who can file against the record.
 */
export const USER_LIST_READERS: readonly UserRole[] = [] as const;

/**
 * Which kind of organisation each role belongs in.
 *
 * 🔴 A DOMAIN INVARIANT, NOT A UI CONVENIENCE. "General Manager" means TWD's
 * approving authority and "Submitter" means the monitored partner's filer;
 * a GM sitting in the SLW organisation would be an approver inside the
 * organisation being approved, and `reportScopeFor`/`projectScopeFor` would
 * scope them as TWD while their org said otherwise. The pairing is fixed here
 * so the invite dialog cannot offer the combination and the server cannot
 * accept it.
 */
export const ORG_TYPE_FOR_ROLE: Record<UserRole, OrgType> = {
	ADMIN: "TWD",
	GM: "TWD",
	TWD_VIEWER: "TWD",
	SLW_SUBMITTER: "SLW",
} as const;

/* =============================================================================
   DERIVED QUESTIONS — the only interface the rest of the module uses
   ========================================================================== */

/** The roles this actor may hand out, in the enum's own display order. */
export function assignableRoles(actor: UserRole): readonly UserRole[] {
	return ROLE_ASSIGNMENT_MATRIX[actor] ?? [];
}

/** May this actor create or assign this role at all? */
export function canAssignRole(actor: UserRole, target: UserRole): boolean {
	return assignableRoles(actor).includes(target);
}

/** May this actor do anything at all on this screen beyond reading it? */
export function canProvision(actor: UserRole): boolean {
	return assignableRoles(actor).length > 0;
}

/** May this actor open `/users`? */
export function canReadUserList(actor: UserRole): boolean {
	return USER_LIST_READERS.includes(actor) || canProvision(actor);
}

/**
 * May this actor administer accounts in an organisation of this type?
 *
 * 🔴 DERIVED FROM THE MATRIX, NOT FROM A SECOND LIST. The rule is: you may
 * administer an organisation of a given type exactly when you can assign at
 * least one role that LIVES in that type. An ADMIN or a GM can assign
 * `SLW_SUBMITTER`, which is an SLW role, so both can administer South Luzon
 * Water accounts — which they must, because onboarding SLW's submitters is
 * half of what this screen is for (CLAUDE.md §2).
 *
 * The previous version consulted a hand-maintained `CROSS_ORG_PROVISIONERS`
 * list, which meant the matrix was not actually the only place policy lived:
 * granting the GM provisioning rights there would have left them unable to
 * invite an SLW submitter until somebody remembered the second list. Deriving
 * it removes the failure mode instead of documenting it.
 *
 * Returns a boolean rather than throwing, because the UI asks the same question
 * to decide what to render. `assertCanAdministerOrg` in
 * `lib/server/users/authz.ts` is the enforcement half, and it calls this.
 */
export function canAdministerOrgType(
	actor: { role: UserRole; orgType: OrgType },
	targetOrgType: OrgType,
): boolean {
	if (!canProvision(actor.role)) return false;
	if (actor.orgType === targetOrgType) return true;
	return assignableRoles(actor.role).some(
		(role) => ORG_TYPE_FOR_ROLE[role] === targetOrgType,
	);
}

/**
 * Does this actor's reach extend past their own kind of organisation?
 *
 * The enforcement half uses it to decide whether to additionally pin the actor
 * to their own organisation ROW via `assertSameOrg` — which matters because
 * `Organization` is a table, not an enum, and more than one row of a type can
 * exist. An actor who can only ever assign roles belonging to their own org
 * type has no business reaching a sibling organisation of that same type.
 */
export function reachesOtherOrgTypes(actor: UserRole): boolean {
	const own = ORG_TYPE_FOR_ROLE[actor];
	return assignableRoles(actor).some((role) => ORG_TYPE_FOR_ROLE[role] !== own);
}

/* =============================================================================
   STATUS — the language of the lifecycle
   ========================================================================== */

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
	PENDING_ACTIVATION: "Invited",
	ACTIVE: "Active",
	DEACTIVATED: "Deactivated",
};

/** What each status means to the administrator reading the row. */
export const USER_STATUS_MEANING: Record<UserStatus, string> = {
	PENDING_ACTIVATION:
		"Invited but has not set a password yet. They cannot sign in until they do.",
	ACTIVE: "Can sign in and use the system.",
	DEACTIVATED:
		"Cannot sign in. Their past reports, decisions and audit entries remain in the record.",
};

/**
 * How long an outstanding invite may sit before the list flags it.
 *
 * A Supabase invite link expires (24 hours by default), so an invite older than
 * that is not "pending", it is dead — and an invite nobody chased is the
 * commonest reason a new officer quietly never gets into the system. Seven days
 * is the point at which the right action stops being "wait" and becomes "ask
 * them, then resend".
 */
export const STALE_INVITE_DAYS = 7;

export function isInviteStale(
	invitedAt: Date | null,
	now: Date = new Date(),
): boolean {
	if (!invitedAt) return false;
	return daysSince(invitedAt, now) >= STALE_INVITE_DAYS;
}

export function daysSince(at: Date, now: Date = new Date()): number {
	return Math.floor((now.getTime() - at.getTime()) / 86_400_000);
}

/* =============================================================================
   RESEND THROTTLE — see §6.6
   ========================================================================== */

/**
 * 🔴 THE PROJECT-LEVEL EMAIL CAP IS A SHARED, EXHAUSTIBLE RESOURCE.
 *
 * Supabase caps outbound auth mail per project, and the recovery flow already
 * hit it (`over_email_send_rate_limit` on the second send, 2026-08-06 — see
 * CLAUDE.md §4). A resend button with no throttle in front of it does not just
 * annoy one administrator: it burns the quota that the General Manager's
 * password reset needs an hour later. So the throttle is not politeness, it is
 * protecting a different feature.
 *
 * Two limits, because they answer different mistakes. The 60-second floor is
 * for the double-click and the "did that work?" reflex. The hourly cap is for
 * the administrator who is convinced the mail is being eaten and keeps trying.
 */
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_RESENDS_PER_HOUR = 5;

export type ResendVerdict =
	| { allowed: true }
	| { allowed: false; reason: "cooldown"; secondsRemaining: number }
	| { allowed: false; reason: "hourly_cap" };

/**
 * Pure: given when the last invite went out and how many have gone out in the
 * last hour, may another be sent?
 *
 * `recentSends` counts sends INSIDE the last hour, counted from the audit trail
 * rather than from a column — the audit log already records every send, so a
 * counter column would be a second copy of a number the record already holds,
 * and the two would drift the first time a row was written outside this path.
 */
export function checkResendAllowed(
	lastInvitedAt: Date | null,
	recentSends: number,
	now: Date = new Date(),
): ResendVerdict {
	if (recentSends >= MAX_RESENDS_PER_HOUR) {
		return { allowed: false, reason: "hourly_cap" };
	}
	if (lastInvitedAt) {
		const elapsed = Math.floor((now.getTime() - lastInvitedAt.getTime()) / 1000);
		if (elapsed < RESEND_COOLDOWN_SECONDS) {
			return {
				allowed: false,
				reason: "cooldown",
				secondsRemaining: RESEND_COOLDOWN_SECONDS - elapsed,
			};
		}
	}
	return { allowed: true };
}

/** The sentence shown when a resend is refused. Names the wait, not the rule. */
export function resendRefusalMessage(verdict: ResendVerdict): string | null {
	if (verdict.allowed) return null;
	if (verdict.reason === "cooldown") {
		return `An invite was just sent. Wait ${verdict.secondsRemaining} second${
			verdict.secondsRemaining === 1 ? "" : "s"
		} before sending another.`;
	}
	return `This account has already been sent ${MAX_RESENDS_PER_HOUR} invites in the past hour, which is the limit. If none of them arrived, the problem is delivery rather than the invite — check the mail configuration before trying again.`;
}
