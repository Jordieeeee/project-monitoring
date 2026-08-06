import "server-only";

import type { Prisma, UserRole, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
	checkResendAllowed,
	MAX_RESENDS_PER_HOUR,
	type ResendVerdict,
} from "@/lib/user-provisioning/policy";

/**
 * Server helpers behind user provisioning. Takes a Prisma client so the same
 * function works inside and outside a transaction; never called from `app/`.
 */

/* =============================================================================
   WHERE THE INVITE LINK LANDS
   ========================================================================== */

/**
 * The absolute URL an invitation must arrive at.
 *
 * 🔴 `/set-password`, NOT `/reset-password`, and it must be allowlisted in the
 * Supabase dashboard IN ITS OWN RIGHT. Supabase silently falls back to the
 * project's Site URL when `redirectTo` is not on the allowlist — no error, no
 * warning, and the invitee lands on the sign-in screen holding a token nothing
 * will redeem. `/reset-password` being allowlisted already does nothing for
 * this path. See the operator checklist in `docs/`.
 *
 * `NEXT_PUBLIC_SITE_URL` is read rather than derived from request headers, for
 * the same reason `recoveryRedirectUrl()` does: `Host` is attacker-controlled,
 * and using it here would let someone point a newly-issued District account's
 * activation link at their own domain — which for an invite is not merely a
 * hijacked reset but a hijacked account that has never had a legitimate owner.
 */
export function inviteRedirectUrl(): string {
	const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
	if (base === "") {
		throw new Error(
			"NEXT_PUBLIC_SITE_URL is not set. User provisioning cannot build the invitation link destination, and deriving it from the request Host header would let an attacker redirect a new account's activation link.",
		);
	}
	return `${base}/set-password`;
}

/* =============================================================================
   PREFLIGHT — does this address already belong to somebody?
   ========================================================================== */

export type ExistingAccount = {
	id: string;
	name: string;
	email: string;
	status: UserStatus;
	invitedAt: Date | null;
};

/**
 * The profile row for an address, if there is one.
 *
 * Case-insensitive on purpose: the caller has already normalised, and the
 * database carries a unique index on `lower(email)`, but a row written before
 * that index existed could still carry mixed case. Matching how the index
 * matches means the preflight and the insert agree about what a duplicate is.
 */
export async function findProfileByEmail(
	email: string,
	client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<ExistingAccount | null> {
	const rows = await client.$queryRaw<ExistingAccount[]>`
		SELECT id, name, email, status, "invitedAt"
		FROM users
		WHERE lower(email) = ${email}
		LIMIT 1
	`;
	return rows[0] ?? null;
}

/* =============================================================================
   🔴 THE LAST-ADMIN GUARD
   ========================================================================== */

/**
 * Refuse any write that would leave the system with no active administrator.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 WHY THIS TAKES ROW LOCKS INSTEAD OF JUST COUNTING.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Postgres runs at READ COMMITTED by default, and Prisma's `$transaction` does
 * not change that. A plain `count()` inside a transaction takes no locks, so
 * two administrators deactivating each other at the same moment BOTH count two
 * active admins, both pass the check, and both commit — leaving zero. Nobody
 * can then invite anybody, change any role, or reactivate anyone, and the only
 * remedy is a hand-written UPDATE in the Supabase dashboard against a
 * production database. That is a permanent lockout of a government system
 * produced by two clicks that were each individually legal.
 *
 * `SELECT ... FOR UPDATE` is what closes it. The first transaction locks every
 * active-admin row; the second blocks on those locks until the first commits,
 * then re-reads and sees the reduced set. It is not an optimistic check that
 * usually wins — the losing transaction cannot proceed until the truth has
 * changed under it.
 *
 * `ORDER BY id` gives every caller the same lock acquisition order, so two
 * transactions locking overlapping sets queue rather than deadlock.
 *
 * `excludingId` is the row about to be changed: deactivating or demoting an
 * admin removes them from the count, so they must not be counted as the reason
 * it is safe.
 *
 * 🟡 IT DOES NOT PROTECT AGAINST DEMOTING THE LAST ADMIN *TO* ADMIN, because
 * that is a no-op the caller filters out earlier, and it deliberately says
 * nothing about GMs or viewers: the system survives with no General Manager
 * (reports queue up), but it cannot be repaired at all with no administrator.
 */
export async function assertAdminRemains(
	tx: Prisma.TransactionClient,
	options: { excludingId: string },
): Promise<number> {
	const remaining = await tx.$queryRaw<Array<{ id: string }>>`
		SELECT id
		FROM users
		WHERE role = 'ADMIN'
		  AND status = 'ACTIVE'
		  AND id <> ${options.excludingId}
		ORDER BY id
		FOR UPDATE
	`;
	return remaining.length;
}

/* =============================================================================
   RESEND THROTTLE
   ========================================================================== */

/**
 * How many invites this account has been sent in the past hour, read from the
 * audit trail.
 *
 * The audit log already records every send (`USER_INVITED` and
 * `USER_INVITE_RESENT`), so counting there rather than keeping a column means
 * there is one number and no way for the two to disagree. It is also the
 * honest source: the question "how many invites went out" is a question about
 * events, and the event log is where events live.
 */
export async function countRecentInviteSends(
	userId: string,
	since: Date,
	client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<number> {
	return client.activityLog.count({
		where: {
			entityType: "User",
			entityId: userId,
			action: { in: ["USER_INVITED", "USER_INVITE_RESENT"] },
			createdAt: { gte: since },
		},
	});
}

/** The full resend verdict for one account, throttle window included. */
export async function resendVerdictFor(
	target: { id: string; invitedAt: Date | null },
	client: Prisma.TransactionClient | typeof prisma = prisma,
	now: Date = new Date(),
): Promise<ResendVerdict> {
	const since = new Date(now.getTime() - 60 * 60 * 1000);
	const recent = await countRecentInviteSends(target.id, since, client);
	return checkResendAllowed(target.invitedAt, recent, now);
}

export { MAX_RESENDS_PER_HOUR };

/* =============================================================================
   ORGANISATIONS
   ========================================================================== */

/**
 * Organisations an invite may target, with their type so the caller can pair
 * them against `ORG_TYPE_FOR_ROLE`.
 *
 * There are two in practice — TWD and SLW — and this is deliberately not
 * hard-coded to that: the integration suites create additional SLW-type
 * organisations, and `Organization` has always been a table rather than an
 * enum. What is fixed is the ROLE-to-TYPE pairing, not the row count.
 */
export async function listOrganizations(
	client: Prisma.TransactionClient | typeof prisma = prisma,
) {
	return client.organization.findMany({
		select: { id: true, name: true, type: true },
		orderBy: [{ type: "asc" }, { name: "asc" }],
	});
}

/** The org a role must live in, resolved to an actual row, or null. */
export async function defaultOrgForRole(
	role: UserRole,
	orgTypeForRole: Record<UserRole, "TWD" | "SLW">,
	client: Prisma.TransactionClient | typeof prisma = prisma,
) {
	return client.organization.findFirst({
		where: { type: orgTypeForRole[role] },
		select: { id: true, name: true, type: true },
		orderBy: { createdAt: "asc" },
	});
}
