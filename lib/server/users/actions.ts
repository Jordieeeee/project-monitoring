"use server";

import "server-only";

import { randomUUID } from "node:crypto";

import { Prisma, type AccountCodePurpose, type UserRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROLE_LABELS } from "@/lib/constants";
import { isInternalRole } from "@/lib/internal-access";
import { issueAccountCode, revokeAccountCodes, type IssuedAccountCode } from "@/lib/server/auth/account-codes";
import { hashPassword } from "@/lib/server/auth/password";
import { deleteUserSessions } from "@/lib/server/auth/session";
import { allRulesMet, PASSWORD_RULES_SENTENCE } from "@/lib/password-reset";
import type { IssuedCode, UserActionState } from "@/lib/types/users";
import { releasedUsername } from "@/lib/usernames";
import {
	ORG_TYPE_FOR_ROLE,
	resendRefusalMessage,
	USER_STATUS_LABELS,
} from "@/lib/user-provisioning/policy";

import {
	assertCanAdministerOrg,
	assertCanAssignRole,
	assertCanProvision,
	assertNotSelf,
} from "./authz";
import {
	assertAdminRemains,
	codeIssueVerdictFor,
	defaultOrgForRole,
	findProfileByEmail,
	recordCountsFor,
} from "./lookups";
import { parseInvite, parseRoleChange, parseUserDetails, type UserDetailsInput } from "./schema";

/**
 * Every mutation on an account. One shape for all of them:
 *
 *   1. resolve the actor (`getCurrentUser`, which already refuses a missing or
 *      non-ACTIVE profile row)
 *   2. authorize against `ROLE_ASSIGNMENT_MATRIX` via the policy module — never
 *      against a literal role comparison
 *   3. validate input
 *   4. perform the operation and write its audit row in ONE transaction
 *   5. revalidate `/users`
 *
 * 🔴 THERE IS NOT ONE LITERAL ROLE COMPARISON FOR PROVISIONING RIGHTS IN THIS
 * FILE. Every `assertCan*` reads the matrix. That is what makes "the GM should
 * be able to invite viewers after all" a one-line change in
 * `lib/user-provisioning/policy.ts` rather than an audit of five actions, a
 * dropdown and a row menu.
 *
 * Since sign-in moved onto the office server, accounts, passwords, sessions and
 * one-time codes all live in this one database. Every operation here is a single
 * transaction; there is no second system to keep in step and nothing to
 * reconcile when one half fails.
 */

/** A rule violation the administrator can understand and act on. */
class ProvisioningError extends Error {
	fieldErrors?: Record<string, string[]>;

	constructor(message: string, fieldErrors?: Record<string, string[]>) {
		super(message);
		this.fieldErrors = fieldErrors;
	}
}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

/**
 * 🔴 A RULE VIOLATION BECOMES A MESSAGE; AN AUTHORIZATION FAILURE THROWS.
 *
 * The house convention, set by `toFailure` in the review actions. "You may not
 * do this at all" and "fix this and try again" must not arrive in the same
 * shape, or a forged request probing what a GM can do gets a polite form error
 * telling it to adjust and retry.
 */
function toFailure(error: unknown): UserActionState {
	if (error instanceof ProvisioningError) {
		return {
			ok: false,
			formError: error.fieldErrors ? undefined : error.message,
			fieldErrors: error.fieldErrors,
		};
	}
	throw error;
}

/** The three fields every audit row in this module carries about the actor. */
type Actor = Awaited<ReturnType<typeof getCurrentUser>>;

function auditData(
	actor: Actor,
	targetId: string,
	action: string,
	details: Prisma.InputJsonValue,
	ipAddress: string | null,
): Prisma.ActivityLogUncheckedCreateInput {
	return {
		userId: actor.id,
		orgId: actor.orgId,
		entityType: "User",
		entityId: targetId,
		action,
		details,
		ipAddress,
	};
}

/** The code as the client may receive it: once, with whom it is for. */
function issuedFor(issued: IssuedAccountCode, person: { name: string; email: string }): IssuedCode {
	return {
		purpose: issued.purpose,
		code: issued.code,
		link: issued.link,
		expiresAt: issued.expiresAt.toISOString(),
		name: person.name,
		email: person.email,
	};
}

/* =============================================================================
   INVITE
   ========================================================================== */

/**
 * Issue an account and its first one-time setup code.
 *
 * The profile row, the code and the audit row are written in ONE transaction,
 * so either all three exist or none do. (This used to be a dual write across
 * Supabase Auth and this database, with a compensating delete and a
 * RECONCILIATION_REQUIRED path for when both halves failed; with sign-in local
 * there is one system and nothing to reconcile.)
 *
 * The code is returned once, for the administrator to hand over in person or
 * by a message only that person reads. Only its hash is stored, and the person
 * chooses their own password with it — nobody at the District ever sees it.
 */
export async function inviteUser(
	_prevState: UserActionState,
	formData: FormData,
): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);

	const parsed = parseInvite(formData);
	if (!parsed.ok) {
		return {
			ok: false,
			formError: parsed.formErrors[0],
			fieldErrors: parsed.fieldErrors,
		};
	}
	const input = parsed.data;

	// 403-equivalent, not a field error. A role outside the actor's permitted
	// set was never offered by the dialog, so a request carrying one is forged.
	assertCanAssignRole(actor, input.role);

	const ipAddress = await clientIp();

	try {
		const org = await prisma.organization.findUnique({
			where: { id: input.orgId },
			select: { id: true, name: true, type: true },
		});
		if (!org) {
			throw new ProvisioningError("That organisation no longer exists.", {
				orgId: ["Choose an organisation."],
			});
		}

		/*
		  The role decides the organisation TYPE, so a mismatch is not a policy
		  question but a nonsense one — a General Manager inside South Luzon
		  Water would be an approver sitting in the organisation being approved.
		  It is a field error rather than a throw because an administrator CAN
		  legitimately arrive here by changing the role after picking an org.
		*/
		if (org.type !== ORG_TYPE_FOR_ROLE[input.role]) {
			throw new ProvisioningError(
				`${ROLE_LABELS[input.role]} is a ${ORG_TYPE_FOR_ROLE[input.role]} role and cannot be created in ${org.name}.`,
				{ orgId: [`Choose a ${ORG_TYPE_FOR_ROLE[input.role]} organisation.`] },
			);
		}

		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: org.id, orgType: org.type },
		);

		/* ── Preflight ─────────────────────────────────────────────────────
		   Three distinct answers, because three different things should happen
		   next. A single "that address is taken" would leave the administrator
		   guessing which of them they are looking at. */
		const existing = await findProfileByEmail(input.email);
		if (existing) {
			switch (existing.status) {
				case "PENDING_ACTIVATION":
					return {
						ok: false,
						conflict: {
							kind: "already_invited",
							email: existing.email,
							userId: existing.id,
							name: existing.name,
							invitedAt: existing.invitedAt?.toISOString(),
						},
					};
				case "ACTIVE":
					return {
						ok: false,
						conflict: {
							kind: "already_active",
							email: existing.email,
							userId: existing.id,
							name: existing.name,
						},
					};
				case "DEACTIVATED":
					return {
						ok: false,
						conflict: {
							kind: "deactivated",
							email: existing.email,
							userId: existing.id,
							name: existing.name,
						},
					};
			}
		}

		const userId = randomUUID();
		let issued: IssuedAccountCode;
		try {
			issued = await prisma.$transaction(async (tx) => {
				await tx.user.create({
					data: {
						id: userId,
						orgId: org.id,
						name: input.name,
						email: input.email,
						// Legacy invite path (console/tests only): a unique, valid username from the address.
						username: `${(input.email.split("@")[0] ?? "").replace(/[^a-z0-9._-]/g, "").replace(/^[._-]+/, "").slice(0, 24) || "user"}-${userId.slice(0, 6)}`,
						role: input.role,
						status: "PENDING_ACTIVATION",
						invitedAt: new Date(),
						invitedById: actor.id,
					},
				});
				const code = await issueAccountCode(tx, { userId, purpose: "INVITE", issuedById: actor.id });
				await tx.activityLog.create({
					data: auditData(
						actor,
						userId,
						"USER_INVITED",
						{
							email: input.email,
							name: input.name,
							role: input.role,
							orgId: org.id,
							orgName: org.name,
							channel: "setup-code",
						},
						ipAddress,
					),
				});
				return code;
			});
		} catch (cause) {
			// The unique index on lower(email) caught a second invitation racing this one.
			if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === "P2002") {
				throw new ProvisioningError("That address was added a moment ago, in another window. Reload the list.");
			}
			throw cause;
		}

		revalidatePath("/users");
		return {
			ok: true,
			message: `${input.name} has been added and will appear as “Invited” until they set a password with the setup code.`,
			issuedCode: issuedFor(issued, { name: input.name, email: input.email }),
		};
	} catch (error) {
		return toFailure(error);
	}
}

/* =============================================================================
   ONE-TIME CODES FOR EXISTING ACCOUNTS
   ========================================================================== */

/**
 * Issue a new code for an account: a setup code for someone still invited, or a
 * reset code for an active account whose holder has forgotten the password.
 *
 * Every earlier unspent code of the same purpose stops working, so the newest
 * code handed over is the only one that works. Issuing a reset code changes
 * nothing else: the current password keeps working, and sessions stay signed
 * in, until the person actually sets a new password with the code.
 *
 * 🔴 THE THROTTLE IS CHECKED AND THE CODE WRITTEN IN ONE TRANSACTION, behind a
 * row lock on the account, so two clicks a moment apart cannot both pass the
 * cooldown and leave the first code silently replaced.
 */
async function issueCodeFor(
	targetId: string,
	purpose: AccountCodePurpose,
): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);
	// A reset for yourself is "Change password" on your account page, which
	// proves the current password first; a code would skip that proof.
	assertNotSelf(actor.id, targetId);

	const ipAddress = await clientIp();
	const requiredStatus = purpose === "INVITE" ? "PENDING_ACTIVATION" : "ACTIVE";

	try {
		const target = await loadTarget(targetId);
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);

		if (!isInternalRole(target.role)) {
			throw new ProvisioningError("Historical accounts cannot sign in to this system. Assign an authorized role first.");
		}
		if (target.status !== requiredStatus) {
			throw new ProvisioningError(
				purpose === "INVITE"
					? `${target.name} is not waiting to set up an account — this account is ${USER_STATUS_LABELS[target.status].toLowerCase()}.`
					: `Only an active account can be given a reset code — this account is ${USER_STATUS_LABELS[target.status].toLowerCase()}.`,
			);
		}

		const issued = await prisma.$transaction(async (tx) => {
			// Lock the row, then decide. Nothing else may issue a code for this
			// account between the verdict and the write.
			const [locked] = await tx.$queryRaw<Array<{ id: string; status: string }>>`
				SELECT id, status FROM users WHERE id = ${targetId} FOR UPDATE
			`;
			if (!locked) throw new ProvisioningError("That account no longer exists.");
			if (locked.status !== requiredStatus) {
				throw new ProvisioningError("That account changed a moment ago. Reload the list.");
			}

			const verdict = await codeIssueVerdictFor(targetId, purpose, tx);
			if (!verdict.allowed) throw new ProvisioningError(resendRefusalMessage(verdict)!);

			if (purpose === "INVITE") {
				await tx.user.update({ where: { id: targetId }, data: { invitedAt: new Date(), invitedById: actor.id } });
			}
			const code = await issueAccountCode(tx, { userId: targetId, purpose, issuedById: actor.id });
			await tx.activityLog.create({
				data: auditData(
					actor,
					targetId,
					purpose === "INVITE" ? "USER_SETUP_CODE_ISSUED" : "PASSWORD_RESET_CODE_ISSUED",
					{ email: target.email, name: target.name },
					ipAddress,
				),
			});
			return code;
		});

		revalidatePath("/users");
		return {
			ok: true,
			message:
				purpose === "INVITE"
					? `New setup code issued for ${target.name}. Any earlier code no longer works.`
					: `Reset code issued for ${target.name}. Their current password keeps working until they use it.`,
			issuedCode: issuedFor(issued, target),
		};
	} catch (error) {
		return toFailure(error);
	}
}

/** A new setup code for an account that has not been activated yet. */
export async function issueSetupCode(
	targetId: string,
	_prevState: UserActionState,
	_formData: FormData,
): Promise<UserActionState> {
	return issueCodeFor(targetId, "INVITE");
}

/** A reset code for an active account whose holder has forgotten the password. */
export async function issueResetCode(
	targetId: string,
	_prevState: UserActionState,
	_formData: FormData,
): Promise<UserActionState> {
	return issueCodeFor(targetId, "RESET");
}

/* =============================================================================
   DEACTIVATE / REACTIVATE
   ========================================================================== */

/**
 * Withdraw access. NEVER a delete.
 *
 * Reports, review decisions, revisions and every audit row reference
 * `users.id`. Deleting one would destroy the record this system exists to
 * preserve, which is why the schema has `ON DELETE RESTRICT` almost everywhere
 * and why this operation is a status change.
 *
 * The status change, the end of every session, the withdrawal of any unspent
 * code and the audit row are ONE transaction, together with the last-admin
 * guard's row locks. The moment it commits the person is out: their next
 * request finds no session.
 */
export async function deactivateUser(
	targetId: string,
	_prevState: UserActionState,
	_formData: FormData,
): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);
	// 🔴 An administrator cannot lock themselves out with a mis-click, and a
	// self-deactivation would also be the one such event with no independent
	// witness in the audit trail.
	assertNotSelf(actor.id, targetId);

	const ipAddress = await clientIp();

	try {
		const target = await loadTarget(targetId);
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);

		if (target.status === "DEACTIVATED") {
			throw new ProvisioningError(`${target.name} is already deactivated.`);
		}

		await prisma.$transaction(async (tx) => {
			if (target.role === "ADMIN") {
				const remaining = await assertAdminRemains(tx, {
					excludingId: targetId,
				});
				if (remaining === 0) {
					throw new ProvisioningError(
						`${target.name} is the only active administrator. Give someone else the Administrator role first, or the District will have no way to manage accounts, projects or baselines.`,
					);
				}
			}

			// Conditional on the row not already being deactivated, so two
			// concurrent deactivations produce exactly one audit row.
			const claimed = await tx.user.updateMany({
				where: { id: targetId, status: { not: "DEACTIVATED" } },
				data: {
					status: "DEACTIVATED",
					deactivatedAt: new Date(),
					deactivatedById: actor.id,
				},
			});
			if (claimed.count !== 1) {
				throw new ProvisioningError(
					"That account was deactivated a moment ago, in another window. Reload the list.",
				);
			}

			const sessionsEnded = await deleteUserSessions(tx, targetId);
			await revokeAccountCodes(tx, targetId);

			await tx.activityLog.create({
				data: auditData(
					actor,
					targetId,
					"USER_DEACTIVATED",
					{
						email: target.email,
						name: target.name,
						role: target.role,
						status: { from: target.status, to: "DEACTIVATED" },
						sessionsEnded,
					},
					ipAddress,
				),
			});
		});

		revalidatePath("/users");
		return {
			ok: true,
			message: `${target.name} has been deactivated. Every session has ended and any unused code no longer works.`,
		};
	} catch (error) {
		return toFailure(error);
	}
}

/**
 * Restore access.
 *
 * 🔴 IT RESTORES TO THE RIGHT STATE, NOT ALWAYS TO `ACTIVE`. Somebody who was
 * invited and deactivated before they ever set a password has no password to
 * come back to — marking them ACTIVE would put an account in the register that
 * looks usable and cannot be signed into. They go back to `PENDING_ACTIVATION`,
 * where the row offers a new setup code. `activatedAt` is the discriminator.
 */
export async function reactivateUser(
	targetId: string,
	_prevState: UserActionState,
	_formData: FormData,
): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);
	assertNotSelf(actor.id, targetId);

	const ipAddress = await clientIp();

	try {
		const target = await loadTarget(targetId);
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);

		if (target.status !== "DEACTIVATED") {
			throw new ProvisioningError(`${target.name} is not deactivated.`);
		}

		if (!isInternalRole(target.role)) throw new Error("Forbidden");
		const lastDeactivation = await prisma.activityLog.findFirst({ where: { entityType: "User", entityId: targetId, action: "USER_DEACTIVATED" }, orderBy: { createdAt: "desc" }, select: { details: true } });
		const prior = lastDeactivation?.details as { status?: { from?: string } } | null;
		const restoredStatus = target.activatedAt || prior?.status?.from === "ACTIVE" ? "ACTIVE" : "PENDING_ACTIVATION";

		await prisma.$transaction(async (tx) => {
			const claimed = await tx.user.updateMany({
				where: { id: targetId, status: "DEACTIVATED" },
				data: {
					status: restoredStatus,
					deactivatedAt: null,
					deactivatedById: null,
				},
			});
			if (claimed.count !== 1) {
				throw new ProvisioningError(
					"That account changed a moment ago, in another window. Reload the list.",
				);
			}

			await tx.activityLog.create({
				data: auditData(
					actor,
					targetId,
					"USER_REACTIVATED",
					{
						email: target.email,
						name: target.name,
						role: target.role,
						status: { from: "DEACTIVATED", to: restoredStatus },
					},
					ipAddress,
				),
			});
		});

		revalidatePath("/users");
		return {
			ok: true,
			message:
				restoredStatus === "ACTIVE"
					? `${target.name} can sign in again with their existing password. If they have forgotten it, issue a reset code.`
					: `${target.name} has been restored as an outstanding invitation. Issue a new setup code so they can set a password.`,
		};
	} catch (error) {
		return toFailure(error);
	}
}

/* =============================================================================
   ROLE CHANGE
   ========================================================================== */

/**
 * Change what someone may do.
 *
 * The last-admin guard applies here as forcefully as to a deactivation:
 * demoting the only active administrator locks the District out of account
 * management exactly as thoroughly as switching them off, and is easier to do
 * by accident because it does not feel destructive.
 *
 * A role change never crosses the organisation boundary. `ORG_TYPE_FOR_ROLE`
 * pairs each role to a kind of organisation, so turning an SLW submitter into a
 * General Manager would mean an approver inside the organisation being
 * approved. That is refused rather than silently moving the person between
 * organisations — which would rewrite the org attribution on everything they
 * have ever filed.
 */
export async function changeUserRole(
	targetId: string,
	_prevState: UserActionState,
	formData: FormData,
): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);
	// 🔴 Self-promotion is the escalation this guard exists for: without it an
	// actor can hand themselves anything their own matrix entry allows, which
	// makes the matrix advisory rather than binding.
	assertNotSelf(actor.id, targetId);

	const parsed = parseRoleChange(formData);
	if (!parsed.ok) {
		return {
			ok: false,
			formError: parsed.formErrors[0],
			fieldErrors: parsed.fieldErrors,
		};
	}
	const nextRole: UserRole = parsed.data.role;

	assertCanAssignRole(actor, nextRole);

	const ipAddress = await clientIp();

	try {
		const target = await loadTarget(targetId);
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);

		if (target.role === nextRole) {
			throw new ProvisioningError(
				`${target.name} is already ${ROLE_LABELS[nextRole]}.`,
			);
		}

		if (ORG_TYPE_FOR_ROLE[nextRole] !== target.org.type) {
			throw new ProvisioningError(
				`${ROLE_LABELS[nextRole]} is a ${ORG_TYPE_FOR_ROLE[nextRole]} role, and ${target.name} belongs to ${target.org.name}. Accounts do not move between organisations — invite a new account instead.`,
			);
		}

		await prisma.$transaction(async (tx) => {
			if (target.role === "ADMIN" && target.status === "ACTIVE") {
				const remaining = await assertAdminRemains(tx, {
					excludingId: targetId,
				});
				if (remaining === 0) {
					throw new ProvisioningError(
						`${target.name} is the only active administrator. Give someone else the Administrator role before changing this one.`,
					);
				}
			}

			// Conditional on the role not having moved under us, so two
			// concurrent changes cannot both record themselves as the one that
			// happened.
			const claimed = await tx.user.updateMany({
				where: { id: targetId, role: target.role },
				data: { role: nextRole },
			});
			if (claimed.count !== 1) {
				throw new ProvisioningError(
					"That account's role changed a moment ago, in another window. Reload the list.",
				);
			}

			await tx.activityLog.create({
				data: auditData(
					actor,
					targetId,
					"USER_ROLE_CHANGED",
					{
						email: target.email,
						name: target.name,
						// Both sides recorded. "Changed to GM" without the previous
						// value is unauditable — the question an auditor asks is what
						// this person could do before, not only what they can do now.
						role: { from: target.role, to: nextRole },
					},
					ipAddress,
				),
			});
		});

		revalidatePath("/users");
		return {
			ok: true,
			message: `${target.name} is now ${ROLE_LABELS[nextRole]}.`,
		};
	} catch (error) {
		return toFailure(error);
	}
}

/* =============================================================================
   SHARED
   ========================================================================== */

async function loadTarget(targetId: string) {
	const target = await prisma.user.findUnique({
		where: { id: targetId },
		select: {
			id: true,
			name: true,
			email: true,
			role: true,
			status: true,
			orgId: true,
			activatedAt: true,
			org: { select: { name: true, type: true } },
		},
	});
	if (!target) {
		throw new ProvisioningError("That account no longer exists.");
	}
	return target;
}

/* =============================================================================
   NEW USER / EDIT USER / DELETE USER (2026-11-19)

   The register's three actions. An administrator types a TEMPORARY password;
   `mustChangePassword` holds the account on /change-password until the person
   chooses their own, so nobody keeps working under a password somebody else
   knows. The earlier invite/code actions above remain for the console
   break-glass path and their tests, but the screen no longer offers them.
   ========================================================================== */

function passwordProblem(password: string, email: string): string | null {
	return allRulesMet(password, email) ? null : `That password does not meet the requirements. ${PASSWORD_RULES_SENTENCE}`;
}

/** Field errors for an address or username another account already holds. */
async function identityConflicts(input: { email: string; username: string }, exceptId?: string) {
	const [byEmail, byUsername] = await Promise.all([
		prisma.user.findFirst({ where: { email: { equals: input.email, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }),
		prisma.user.findFirst({ where: { username: { equals: input.username, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }),
	]);
	const fieldErrors: Record<string, string[]> = {};
	if (byEmail) fieldErrors.email = ["Another account already uses this email address."];
	if (byUsername) fieldErrors.username = ["This username is taken. Try adding an initial or a number."];
	return Object.keys(fieldErrors).length ? fieldErrors : null;
}

function uniqueViolation(error: unknown): UserActionState | null {
	if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
		return { ok: false, formError: "That email address or username was just taken by another account. Choose a different one." };
	}
	return null;
}

function parsedOrFailure(parsed: ReturnType<typeof parseUserDetails>): UserDetailsInput | UserActionState {
	if (parsed.ok) return parsed.data;
	return { ok: false, formError: parsed.formErrors[0], fieldErrors: parsed.fieldErrors };
}

export async function createUser(_prevState: UserActionState, formData: FormData): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);

	const parsed = parsedOrFailure(parseUserDetails(formData, { requirePassword: true }));
	if ("ok" in parsed) return parsed;
	const input = parsed;
	// 403-equivalent: the dialog only offers roles the actor may assign.
	assertCanAssignRole(actor, input.role);

	const weak = passwordProblem(input.password!, input.email);
	if (weak) return { ok: false, fieldErrors: { password: [weak] } };

	const conflicts = await identityConflicts(input);
	if (conflicts) return { ok: false, fieldErrors: conflicts };

	const ipAddress = await clientIp();
	try {
		const org = await defaultOrgForRole(input.role, ORG_TYPE_FOR_ROLE);
		if (!org) throw new ProvisioningError("No Tanauan Water District organisation is set up in the database. Run the seed first.");
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: org.id, orgType: org.type },
		);
		const passwordHash = await hashPassword(input.password!);
		const userId = randomUUID();
		await prisma.$transaction(async (tx) => {
			const now = new Date();
			await tx.user.create({
				data: {
					id: userId,
					orgId: org.id,
					name: input.name,
					username: input.username,
					email: input.email,
					role: input.role,
					status: "ACTIVE",
					passwordHash,
					passwordChangedAt: now,
					mustChangePassword: true,
					invitedAt: now,
					invitedById: actor.id,
				},
			});
			await tx.activityLog.create({
				data: auditData(actor, userId, "USER_CREATED", { name: input.name, username: input.username, email: input.email, role: input.role, temporaryPassword: true }, ipAddress),
			});
		});
		revalidatePath("/users");
		return {
			ok: true,
			message: `${input.name} can now sign in as “${input.username}”. Give them the temporary password in person; they will choose their own when they first sign in.`,
		};
	} catch (error) {
		return uniqueViolation(error) ?? toFailure(error);
	}
}

export async function updateUser(targetId: string, _prevState: UserActionState, formData: FormData): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);

	const parsed = parsedOrFailure(parseUserDetails(formData, { requirePassword: false }));
	if ("ok" in parsed) return parsed;
	const input = parsed;
	const self = actor.id === targetId;

	const ipAddress = await clientIp();
	try {
		const target = await prisma.user.findUnique({
			where: { id: targetId },
			select: { id: true, name: true, username: true, email: true, role: true, status: true, orgId: true, org: { select: { name: true, type: true } } },
		});
		if (!target || target.status === "DEACTIVATED") throw new ProvisioningError("That account no longer exists. Reload the list.");
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);

		const roleChanged = target.role !== input.role;
		if (roleChanged) {
			// Self-promotion or self-demotion: the matrix is binding only if nobody edits their own row.
			if (self) return { ok: false, fieldErrors: { role: ["You cannot change your own role. Ask another administrator."] } };
			assertCanAssignRole(actor, input.role);
			if (ORG_TYPE_FOR_ROLE[input.role] !== target.org.type) throw new ProvisioningError(`${ROLE_LABELS[input.role]} cannot be given to an account in ${target.org.name}.`);
		}
		if (input.password && self) {
			return { ok: false, fieldErrors: { password: ["You cannot set a temporary password on your own account. Ask another administrator, or use Forgot password."] } };
		}
		if (input.password) {
			const weak = passwordProblem(input.password, input.email);
			if (weak) return { ok: false, fieldErrors: { password: [weak] } };
		}
		const conflicts = await identityConflicts(input, targetId);
		if (conflicts) return { ok: false, fieldErrors: conflicts };

		const changes: Record<string, { from: string; to: string }> = {};
		for (const field of ["name", "username", "email", "role"] as const) {
			if (target[field] !== input[field]) changes[field] = { from: target[field], to: input[field] };
		}
		if (!Object.keys(changes).length && !input.password) return { ok: true, message: "Nothing changed." };

		const passwordHash = input.password ? await hashPassword(input.password) : null;
		await prisma.$transaction(async (tx) => {
			if (roleChanged && target.role === "ADMIN" && target.status === "ACTIVE") {
				const remaining = await assertAdminRemains(tx, { excludingId: targetId });
				if (remaining === 0) throw new ProvisioningError(`${target.name} is the only active administrator. Make someone else an Administrator first.`);
			}
			const now = new Date();
			const claimed = await tx.user.updateMany({
				where: { id: targetId, role: target.role, status: { not: "DEACTIVATED" } },
				data: {
					name: input.name,
					username: input.username,
					email: input.email,
					role: input.role,
					...(passwordHash ? { passwordHash, passwordChangedAt: now, mustChangePassword: true, status: "ACTIVE" as const } : {}),
				},
			});
			if (claimed.count !== 1) throw new ProvisioningError("That account changed a moment ago, in another window. Reload the list.");
			let sessionsEnded = 0;
			if (passwordHash) {
				// A new password ends every session and withdraws any unused code.
				sessionsEnded = await deleteUserSessions(tx, targetId);
				await revokeAccountCodes(tx, targetId);
			}
			await tx.activityLog.create({
				data: auditData(actor, targetId, roleChanged ? "USER_ROLE_CHANGED" : "USER_UPDATED", { ...changes, ...(passwordHash ? { temporaryPasswordSet: true, sessionsEnded } : {}) }, ipAddress),
			});
		});
		revalidatePath("/users");
		revalidatePath("/", "layout");
		return {
			ok: true,
			message: input.password
				? `${input.name}'s details are saved and their temporary password is set. They have been signed out everywhere.`
				: `${input.name}'s details are saved.`,
		};
	} catch (error) {
		return uniqueViolation(error) ?? toFailure(error);
	}
}

/**
 * Delete, as the user chose (2026-11-19): an account with NO records is
 * removed for good; one that has uploaded, changed or signed in to anything
 * keeps its row — every past action still names the person — but loses access
 * and leaves the list. The register says in advance which will happen.
 */
export async function deleteUser(targetId: string, _prevState: UserActionState, _formData: FormData): Promise<UserActionState> {
	const actor = await getCurrentUser();
	assertCanProvision(actor);
	assertNotSelf(actor.id, targetId);

	const ipAddress = await clientIp();
	try {
		const target = await loadTarget(targetId);
		assertCanAdministerOrg(
			{ role: actor.role, orgId: actor.orgId, orgType: actor.org.type },
			{ orgId: target.orgId, orgType: target.org.type },
		);
		if (target.status === "DEACTIVATED") throw new ProvisioningError(`${target.name} was already removed. Reload the list.`);

		const erased = await prisma.$transaction(async (tx) => {
			if (target.role === "ADMIN" && target.status === "ACTIVE") {
				const remaining = await assertAdminRemains(tx, { excludingId: targetId });
				if (remaining === 0) throw new ProvisioningError(`${target.name} is the only active administrator and cannot be deleted. Make someone else an Administrator first.`);
			}
			// Locks the row so a sign-in or upload cannot slip in between the count and the delete.
			const [locked] = await tx.$queryRaw<{ username: string }[]>`SELECT username FROM users WHERE id = ${targetId} FOR UPDATE`;
			const records = await recordCountsFor(tx, targetId);
			const details = { name: target.name, email: target.email, role: target.role, username: locked?.username ?? null };
			if (records === 0) {
				await tx.accountCode.deleteMany({ where: { userId: targetId } });
				await tx.user.delete({ where: { id: targetId } });
				await tx.activityLog.create({ data: auditData(actor, targetId, "USER_DELETED", details, ipAddress) });
				return true;
			}
			// The row stays for its records, but it gives up its username so the name
			// can be reused (it can no longer sign in, so nothing needs it). The old
			// name is in `details.username`. See releasedUsername().
			const parkedUsername = releasedUsername(targetId);
			await tx.user.update({
				where: { id: targetId },
				data: { status: "DEACTIVATED", deactivatedAt: new Date(), deactivatedById: actor.id, mustChangePassword: false, username: parkedUsername },
			});
			const sessionsEnded = await deleteUserSessions(tx, targetId);
			await revokeAccountCodes(tx, targetId);
			await tx.activityLog.create({
				data: auditData(actor, targetId, "USER_REMOVED", { ...details, recordsKept: records, sessionsEnded, usernameReleasedTo: parkedUsername }, ipAddress),
			});
			return false;
		});
		revalidatePath("/users");
		return {
			ok: true,
			message: erased
				? `${target.name}'s account was deleted.`
				: `${target.name} can no longer sign in and has been removed from the list. Their past work still shows their name.`,
		};
	} catch (error) {
		return toFailure(error);
	}
}
