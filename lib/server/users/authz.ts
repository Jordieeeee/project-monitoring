import "server-only";

import type { OrgType, UserRole } from "@prisma/client";

import { assertSameOrg } from "@/lib/authz";
import {
	canAdministerOrgType,
	canAssignRole,
	canProvision,
	canReadUserList,
	reachesOtherOrgTypes,
} from "@/lib/user-provisioning/policy";

/**
 * The enforcement half of the provisioning policy.
 *
 * 🔴 IT IS A SEPARATE MODULE FOR ONE CONCRETE REASON: `lib/authz.ts` may not
 * reach a client bundle (CLAUDE.md §7.2), and `lib/user-provisioning/policy.ts`
 * DOES — the invite dialog reads `ORG_TYPE_FOR_ROLE` from it and the row menu
 * reads the matrix. Putting these guards there imported `assertSameOrg` into
 * the browser, which the static import-graph test in
 * `lib/__tests__/secret-containment.test.ts` caught.
 *
 * So the split is along the only line that matters: DECISIONS (booleans, pure,
 * client-safe) stay in the policy module; THROWING (server-only) lives here.
 * Every function below delegates its decision to the policy module, so there is
 * still exactly one `ROLE_ASSIGNMENT_MATRIX` and one definition of every rule —
 * this file adds no policy of its own, and must never be allowed to.
 */

/**
 * Thrown for a request the actor was never entitled to make.
 *
 * 🔴 DELIBERATELY NOT AN `ActionState` FAILURE. A validation error says "fix
 * this and try again"; this says "you may not do this at all", and the two must
 * not be answered with the same shape. §6.1 of the brief asks for a
 * 403-equivalent, and in this codebase the 403-equivalent is a throw — the
 * house convention set by `toFailure` in the review actions, where
 * authorization failures are explicitly not the caller's to correct. It carries
 * the same message `assertRole` does, so a forged POST cannot tell the two
 * apart.
 */
export class ProvisioningForbiddenError extends Error {
	constructor(message = "Forbidden") {
		super(message);
		this.name = "ProvisioningForbiddenError";
	}
}

export function assertCanReadUserList(actor: { role: UserRole }): void {
	if (!canReadUserList(actor.role)) throw new ProvisioningForbiddenError();
}

export function assertCanProvision(actor: { role: UserRole }): void {
	if (!canProvision(actor.role)) throw new ProvisioningForbiddenError();
}

/** The role check every mutating action makes before it validates anything. */
export function assertCanAssignRole(
	actor: { role: UserRole },
	target: UserRole,
): void {
	if (!canAssignRole(actor.role, target)) throw new ProvisioningForbiddenError();
}

/**
 * The org check, in two steps that answer two different questions.
 *
 * FIRST, the TYPE: may this actor administer accounts in an organisation of
 * this kind at all? Derived from the matrix — an actor may reach an org type
 * exactly when they can assign a role that lives there.
 *
 * THEN, THE ROW, but only for an actor whose reach does not extend past their
 * own kind of organisation. `Organization` is a table rather than an enum, and
 * more than one row of a type can exist (the integration suites create extra
 * SLW organisations), so "the right type" is not the same claim as "your
 * organisation". That second check routes through `assertSameOrg`, which keeps
 * one definition of "same organisation" in the codebase rather than a second
 * copy that agrees with it by coincidence.
 *
 * ADMIN and GM both reach past their own type — both can assign
 * `SLW_SUBMITTER` — so neither is pinned to a row, which is what lets TWD staff
 * administer South Luzon Water's accounts.
 */
export function assertCanAdministerOrg(
	actor: { role: UserRole; orgId: string; orgType: OrgType },
	target: { orgId: string; orgType: OrgType },
): void {
	assertCanProvision(actor);
	if (!canAdministerOrgType(actor, target.orgType)) {
		throw new ProvisioningForbiddenError();
	}
	if (!reachesOtherOrgTypes(actor.role)) {
		// `assertSameOrg` throws `Error("Forbidden")` with the same message this
		// module's own error carries, so the two are indistinguishable outside.
		assertSameOrg(actor, target.orgId);
	}
}

/**
 * 🔴 NO SELF-MODIFICATION, AND IT IS ITS OWN RULE RATHER THAN A SPECIAL CASE
 * INSIDE EACH ACTION.
 *
 * An administrator who can change their own role can promote themselves past
 * whatever the matrix says; one who can deactivate themselves can lock the
 * District out of its own system with a mis-click and no second confirmation
 * step in between. Neither has a legitimate use here — a person who should stop
 * being an administrator is changed by another administrator, which is also the
 * only version of the event that produces a meaningful audit row (someone other
 * than the subject decided it).
 *
 * Reading your own row is untouched. This is about writing.
 */
export function assertNotSelf(actorId: string, targetId: string): void {
	if (actorId === targetId) {
		throw new ProvisioningForbiddenError(
			"Forbidden: an account cannot be changed by the person it belongs to.",
		);
	}
}
