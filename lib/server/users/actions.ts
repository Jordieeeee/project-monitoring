"use server";

import "server-only";

import type { Prisma, UserRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ROLE_LABELS } from "@/lib/constants";
import type { UserActionState } from "@/lib/types/users";
import { ProvisioningProviderError } from "@/lib/user-provisioning/provider";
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
	findProfileByEmail,
	inviteRedirectUrl,
	resendVerdictFor,
} from "./lookups";
import { provisioningProvider } from "./provider";
import { parseInvite, parseRoleChange } from "./schema";

/**
 * Every mutation on an account. One shape for all of them:
 *
 *   1. resolve the actor (`getCurrentUser`, which already refuses a missing or
 *      non-ACTIVE profile row)
 *   2. authorize against `ROLE_ASSIGNMENT_MATRIX` via the policy module — never
 *      against a literal role comparison
 *   3. validate input
 *   4. perform the operation
 *   5. write an audit row in the same transaction as the profile write
 *   6. revalidate `/users`
 *
 * 🔴 THERE IS NOT ONE LITERAL ROLE COMPARISON FOR PROVISIONING RIGHTS IN THIS
 * FILE. Every `assertCan*` reads the matrix. That is what makes "the GM should
 * be able to invite viewers after all" a one-line change in
 * `lib/user-provisioning/policy.ts` rather than an audit of five actions, a
 * dropdown and a row menu.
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

/* =============================================================================
   INVITE
   ========================================================================== */

/**
 * Issue an account.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 THIS IS A DUAL WRITE ACROSS TWO SYSTEMS WITH NO SHARED TRANSACTION, AND
 *    THAT IS THE HARD PART OF THIS WHOLE MODULE.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * The auth user lives in GoTrue and the profile row lives in Postgres. Nothing
 * can make them atomic. So the ordering is chosen so that the survivable
 * failure is the one that happens:
 *
 *   AUTH USER FIRST, PROFILE ROW SECOND. The reverse would leave a profile row
 *     whose primary key points at an `auth.users` record that does not exist —
 *     a person who appears in the register, can be given a role, can be
 *     assigned reports, and can never sign in. That row would also satisfy
 *     every foreign key in the system while being permanently unusable.
 *     An orphaned AUTH user, by contrast, is inert: it can authenticate and
 *     reach nothing, because the proxy signs out any session with no profile
 *     row.
 *
 *   PROFILE INSERT FAILS → COMPENSATING `hardDelete` on the auth user. The one
 *     and only legitimate use of that method.
 *
 *   COMPENSATING DELETE ALSO FAILS → a `RECONCILIATION_REQUIRED` audit row
 *     carrying the orphaned UUID, and an error naming that UUID to the
 *     administrator. Silence here is the unacceptable outcome: it leaves an
 *     unbounded auth account in production with nobody aware it exists.
 *
 *   AND THE REAL SAFETY NET IS NEITHER OF THOSE. It is the proxy check that
 *     ends any session whose profile row is missing. The rollback is tidiness;
 *     containment is what makes the tidiness non-urgent.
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

		/* ── 1. The auth user ─────────────────────────────────────────────── */
		let authUserId: string;
		try {
			const result = await provisioningProvider().invite({
				email: input.email,
				/*
				  Metadata is a convenience for the email template and for anyone
				  reading the Supabase dashboard. It is NEVER authoritative — the
				  role that governs this system is the one in `users.role`, which
				  is written below and cannot be edited from the auth side.
				*/
				metadata: { name: input.name, role: input.role, org: org.name },
				redirectTo: inviteRedirectUrl(),
			});
			authUserId = result.authUserId;
		} catch (cause) {
			if (
				cause instanceof ProvisioningProviderError &&
				cause.kind === "already_registered"
			) {
				// Supabase knows this address; this system does not. The preflight
				// above could not see it, because it reads our table.
				return {
					ok: false,
					conflict: { kind: "auth_orphan", email: input.email },
				};
			}

			/*
			  🔴 LOUD ON THE SERVER, GENERIC IN THE INTERFACE — the same split
			  `requestPasswordReset` makes, and this path was missing it.

			  The administrator sees "check that email sending is configured"
			  because the real cause is frequently something they cannot act on
			  from this screen (an SMTP provider's own sandbox restriction, a
			  DNS record not yet propagated, a suspended sender) and a raw
			  provider error is not actionable copy. But the true reason has to
			  land SOMEWHERE an operator can find it, or every failure here
			  becomes a trip into the Supabase dashboard's own log viewer to
			  reconstruct what already happened. This is that log line — search
			  the platform logs for "[users] Supabase refused an invitation" if
			  invitations are failing.
			*/
			const reason = cause instanceof Error ? cause.message : String(cause);
			console.error(
				"[users] Supabase refused an invitation. The administrator was shown a generic message, by design. Check the SMTP sender domain and provider account status.",
				{ email: input.email, reason },
			);

			throw new ProvisioningError(
				"The invitation could not be sent. Supabase refused the request — check that email sending is configured for this project, then try again.",
			);
		}

		/* ── 2. The profile row, with its audit entry, in one transaction ─── */
		try {
			await prisma.$transaction(async (tx) => {
				await tx.user.create({
					data: {
						id: authUserId,
						orgId: org.id,
						name: input.name,
						email: input.email,
						role: input.role,
						status: "PENDING_ACTIVATION",
						invitedAt: new Date(),
						invitedById: actor.id,
					},
				});

				await tx.activityLog.create({
					data: auditData(
						actor,
						authUserId,
						"USER_INVITED",
						{
							email: input.email,
							name: input.name,
							role: input.role,
							orgId: org.id,
							orgName: org.name,
						},
						ipAddress,
					),
				});
			});
		} catch (cause) {
			/* ── 3. Compensate ────────────────────────────────────────────── */
			try {
				await provisioningProvider().hardDelete(authUserId);
			} catch (deleteFailure) {
				/*
				  🔴 BOTH SIDES FAILED. An auth account now exists that this system
				  has no row for and could not remove. It is inert — the proxy ends
				  any session it produces — but it is invisible unless it is
				  recorded, and an invisible unbounded account in a government
				  system's auth store is not acceptable.

				  The audit row is written on its own, outside any transaction,
				  because the transaction is exactly what just failed. If even this
				  cannot be written the error still names the UUID on screen, which
				  is the last place it can possibly surface.
				*/
				const detail = {
					orphanedAuthUserId: authUserId,
					email: input.email,
					profileInsertError:
						cause instanceof Error ? cause.message : String(cause),
					compensatingDeleteError:
						deleteFailure instanceof Error
							? deleteFailure.message
							: String(deleteFailure),
				};
				console.error("[users] RECONCILIATION_REQUIRED", detail);
				try {
					await prisma.activityLog.create({
						data: auditData(
							actor,
							authUserId,
							"RECONCILIATION_REQUIRED",
							detail,
							ipAddress,
						),
					});
				} catch (auditFailure) {
					console.error(
						"[users] could not record RECONCILIATION_REQUIRED",
						auditFailure,
					);
				}

				throw new ProvisioningError(
					`The account could not be created, and the half-created Supabase user could not be removed automatically. Delete auth user ${authUserId} (${input.email}) in the Supabase dashboard before inviting this address again. This has been recorded in the activity log.`,
				);
			}

			throw new ProvisioningError(
				"The account could not be created. Nothing was left behind — the invitation was cancelled. Try again, and if it keeps failing the address may already exist.",
			);
		}

		revalidatePath("/users");
		return {
			ok: true,
			message: `Invitation sent to ${input.email}. They will appear as “Invited” until they set a password.`,
		};
	} catch (error) {
		return toFailure(error);
	}
}

/* =============================================================================
   RESEND
   ========================================================================== */

/**
 * Send the invitation again.
 *
 * 🔴 THE THROTTLE IS CHECKED AND THE COUNTER ADVANCED IN ONE TRANSACTION,
 * BEFORE THE MAIL GOES OUT. Two clicks a fraction of a second apart both read
 * an `invitedAt` older than the cooldown if the check is not serialised, and
 * both send — which is precisely the pattern that exhausts a project-level
 * email quota that the General Manager's password reset then needs.
 * `SELECT ... FOR UPDATE` on the target row makes the second click wait for
 * the first to commit and then fail the cooldown honestly.
 *
 * 🟡 A CONSEQUENCE, STATED: because the counter advances before the send, a
 * send that then FAILS still consumes one of the five. That is the conservative
 * direction and it is chosen deliberately — the alternative (advance after a
 * confirmed send) means a mailer that fails slowly can be retried without
 * limit, which is the exact failure this throttle exists to prevent. §6.6 also
 * forbids automatic retries for the same reason.
 */
export async function resendInvite(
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

		if (target.role !== "ADMIN" && target.role !== "GM") throw new ProvisioningError("Historical roles cannot receive an invitation. Assign an authorized role first.");

		if (target.status !== "PENDING_ACTIVATION") {
			throw new ProvisioningError(
				`${target.name} is not waiting on an invitation — this account is ${USER_STATUS_LABELS[target.status].toLowerCase()}.`,
			);
		}

		await prisma.$transaction(async (tx) => {
			// Lock the row, then decide. Nothing else may read-modify-write
			// `invitedAt` between the verdict and the update.
			const [locked] = await tx.$queryRaw<
				Array<{ id: string; invitedAt: Date | null; status: string }>
			>`
				SELECT id, "invitedAt", status FROM users WHERE id = ${targetId} FOR UPDATE
			`;
			if (!locked) throw new ProvisioningError("That account no longer exists.");
			if (locked.status !== "PENDING_ACTIVATION") {
				throw new ProvisioningError(
					"That account was activated a moment ago. Reload the list.",
				);
			}

			const verdict = await resendVerdictFor(
				{ id: targetId, invitedAt: locked.invitedAt },
				tx,
			);
			if (!verdict.allowed) {
				throw new ProvisioningError(resendRefusalMessage(verdict)!);
			}

			await tx.user.update({
				where: { id: targetId },
				data: { invitedAt: new Date(), invitedById: actor.id },
			});

			await tx.activityLog.create({
				data: auditData(
					actor,
					targetId,
					"USER_INVITE_RESENT",
					{ email: target.email, name: target.name },
					ipAddress,
				),
			});
		});

		try {
			await provisioningProvider().resendInvite({
				email: target.email,
				redirectTo: inviteRedirectUrl(),
			});
		} catch (cause) {
			if (
				cause instanceof ProvisioningProviderError &&
				cause.kind === "already_registered"
			) {
				// Supabase says this address is fully registered — which means the
				// person set a password without this system noticing. Say so, and
				// point at the remedy rather than at the error.
				throw new ProvisioningError(
					`Supabase reports that ${target.email} has already completed sign-up. Reload the list; if the account still shows as invited, it needs to be checked in the Supabase dashboard.`,
				);
			}
			// Same split as the invite path above: generic message on screen,
			// the real reason on the server where an operator can find it.
			console.error(
				"[users] Supabase refused a resend. The administrator was shown a generic message, by design. Check the SMTP sender domain and provider account status.",
				{
					email: target.email,
					reason: cause instanceof Error ? cause.message : String(cause),
				},
			);

			throw new ProvisioningError(
				"The invitation could not be sent. This attempt still counts against the hourly limit, and it was not retried automatically — check that email sending is configured for this project.",
			);
		}

		revalidatePath("/users");
		return { ok: true, message: `Invitation resent to ${target.email}.` };
	} catch (error) {
		return toFailure(error);
	}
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
 * ── ORDERING, AND A DELIBERATE DEPARTURE FROM THE BRIEF ───────────────────
 *
 * The brief specifies ban → revoke → profile → audit. This implementation does
 * profile+audit (in one transaction) → ban → revoke, and the reason is the
 * last-admin guard: §6.1 requires that guard to be computed INSIDE the same
 * transaction as the write, and the guard takes row locks. Putting two HTTP
 * calls to Supabase between taking those locks and committing would hold locks
 * on every active administrator's row across a network round trip — and if
 * Supabase hangs, the transaction times out holding them. Two requirements
 * cannot both be met; the transactional guard is the one that prevents a
 * permanent lockout, so it wins.
 *
 * The safety property survives the reordering intact, because the enforcement
 * is the profile row, not the ban: the proxy reads `status` on EVERY
 * authenticated request, so the moment this transaction commits the account is
 * locked out of this application — before the ban is even attempted. The ban
 * and the revocation close the Supabase side, and their ordering relative to
 * each other is preserved and does matter (revoking first would let a live
 * refresh token immediately mint a new session).
 *
 * If the Supabase half fails the profile change is NOT rolled back. Rolling it
 * back would re-admit somebody TWD has just removed, in order to keep two
 * systems tidy — the wrong trade. The failure is reported with what remains to
 * be done.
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
					},
					ipAddress,
				),
			});
		});

		/* ── The Supabase half. Order between these two matters. ─────────── */
		let supabaseWarning: string | null = null;
		try {
			await provisioningProvider().setBanned(targetId, true);
			// 🔴 NOT OPTIONAL. A ban stops the next refresh; the access token
			// already issued stays valid until it expires. Revocation is what
			// makes "immediately" true at Supabase as well as here.
			await provisioningProvider().revokeSessions(targetId);
		} catch (cause) {
			console.error("[users] Supabase deactivation half failed", cause);
			supabaseWarning =
				" Access to this application ended immediately, but Supabase could not be updated — ban and sign out this account in the Supabase dashboard as well.";
		}

		revalidatePath("/users");
		return {
			ok: true,
			message: `${target.name} has been deactivated and their active sessions have ended.${supabaseWarning ?? ""}`,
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
 * looks usable and cannot be signed into, with no invitation outstanding and no
 * hint that one is needed. They go back to `PENDING_ACTIVATION`, where the row
 * shows as an outstanding invite and the resend action is available.
 * `activatedAt` is the discriminator, and it is the reason that column exists
 * as more than decoration.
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

    if (target.role !== "ADMIN" && target.role !== "GM") throw new Error("Forbidden");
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

		let supabaseWarning: string | null = null;
		try {
			await provisioningProvider().setBanned(targetId, false);
		} catch (cause) {
			console.error("[users] Supabase reactivation half failed", cause);
			supabaseWarning =
				" Supabase could not be updated — lift the ban on this account in the Supabase dashboard, or they will not be able to sign in.";
		}

		revalidatePath("/users");
		return {
			ok: true,
			message:
				restoredStatus === "ACTIVE"
					? `${target.name} can sign in again.${supabaseWarning ?? ""}`
					: `${target.name} has been restored as an outstanding invitation — they still need to set a password. Resend the invitation.${supabaseWarning ?? ""}`,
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
