import "server-only";

import type { Prisma, UserRole, UserStatus } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
	assignableRoles,
	canAdministerOrgType,
	canProvision,
} from "@/lib/user-provisioning/policy";

import { assertCanReadUserList } from "./authz";
import { listOrganizations } from "./lookups";

/**
 * Reads for the account register. No mutations live in this file.
 *
 * 🔴 EVERY READ AUTHORIZES ITSELF. `assertCanReadUserList` runs before any
 * query, so a direct call from anywhere — a route handler, another action, a
 * forged request — is answered the same way the screen would be. The screen
 * hiding a menu item is never the check (CLAUDE.md §7.1).
 */

export type UserListItem = {
	id: string;
	name: string;
	email: string;
	role: UserRole;
	status: UserStatus;
	orgName: string;
	orgType: "TWD" | "SLW";
	orgId: string;
	lastLogin: Date | null;
	invitedAt: Date | null;
	activatedAt: Date | null;
	deactivatedAt: Date | null;
	invitedByName: string | null;
	deactivatedByName: string | null;
	/** True for the signed-in actor's own row. Drives the "you" treatment. */
	isSelf: boolean;
	/** Actions the actor may take on THIS row, decided server-side. */
	canChangeRole: boolean;
	canDeactivate: boolean;
	canReactivate: boolean;
	canResendInvite: boolean;
};

export type UserFilters = {
	view?: string;
	role?: string;
	status?: string;
	q?: string;
};

const SELECT = {
	id: true,
	name: true,
	email: true,
	role: true,
	status: true,
	orgId: true,
	lastLogin: true,
	invitedAt: true,
	activatedAt: true,
	deactivatedAt: true,
	org: { select: { name: true, type: true } },
	invitedBy: { select: { name: true } },
	deactivatedBy: { select: { name: true } },
} satisfies Prisma.UserSelect;

function isRole(value: string | undefined): value is UserRole {
	return (
		value === "ADMIN" ||
		value === "GM" ||
		value === "TWD_VIEWER" ||
		value === "SLW_SUBMITTER"
	);
}

function isStatus(value: string | undefined): value is UserStatus {
	return (
		value === "ACTIVE" ||
		value === "PENDING_ACTIVATION" ||
		value === "DEACTIVATED"
	);
}

/** Presentation scope only; authorization remains in the existing guards. */
function accountViewScope(view?: string): Prisma.UserWhereInput {
    const internal: Prisma.UserWhereInput = { role: { in: ["ADMIN", "GM"] }, org: { type: "TWD" } };
    return view === "historical" ? { NOT: internal } : internal;
}

/**
 * The register, filtered.
 *
 * Ordering answers the question the screen exists for. Outstanding invites come
 * first — a `PENDING_ACTIVATION` row is the only kind that is WAITING on
 * somebody, and an invite nobody chased is the commonest way a new officer
 * quietly never gets into the system. Deactivated rows sink to the bottom: they
 * are kept for the record, not for attention. Everything else is alphabetical,
 * because the remaining question is "find this person".
 */
export async function listUsers(filters: UserFilters = {}) {
	const actor = await getCurrentUser();
	assertCanReadUserList(actor);

	const where: Prisma.UserWhereInput = { AND: [accountViewScope(filters.view)] };
	if (isRole(filters.role)) where.role = filters.role;
	if (isStatus(filters.status)) where.status = filters.status;

	const search = filters.q?.trim();
	if (search) {
		// Name or address. `mode: "insensitive"` rather than lowercasing the
		// column, so the index on `lower(email)` is not the only way in and the
		// name is searchable on the same terms.
		where.OR = [
			{ name: { contains: search, mode: "insensitive" } },
			{ email: { contains: search, mode: "insensitive" } },
		];
	}

	const rows = await prisma.user.findMany({
		where,
		select: SELECT,
		orderBy: [{ status: "asc" }, { name: "asc" }],
	});

	const actorOrgType = actor.org.type;
	const assignable = assignableRoles(actor.role);

	/*
	  STATUS ORDERING IS DONE HERE, NOT IN SQL. The enum's declaration order is
	  PENDING_ACTIVATION, ACTIVE, DEACTIVATED, which Postgres sorts by
	  definition order — and that happens to be exactly the order this screen
	  wants. Relying on that silently would make the screen's ordering a
	  property of the enum's declaration order, which is a trap for whoever adds
	  a fourth status. So it is stated.
	*/
	const STATUS_RANK: Record<UserStatus, number> = {
		PENDING_ACTIVATION: 0,
		ACTIVE: 1,
		DEACTIVATED: 2,
	};

	const users: UserListItem[] = rows
		.map((row) => {
			const isSelf = row.id === actor.id;
			/*
			  Every one of these is re-derived server-side in the action. What
			  they decide here is only whether a control RENDERS — a menu that
			  offers an action the server will refuse is a worse screen, but a
			  menu that hides one is never the security boundary.
			*/
			const mayAdminister =
				canProvision(actor.role) &&
				canAdministerOrgType(
					{ role: actor.role, orgType: actorOrgType },
					row.org.type,
				) &&
				!isSelf;

			return {
				id: row.id,
				name: row.name,
				email: row.email,
				role: row.role,
				status: row.status,
				orgId: row.orgId,
				orgName: row.org.name,
				orgType: row.org.type,
				lastLogin: row.lastLogin,
				invitedAt: row.invitedAt,
				activatedAt: row.activatedAt,
				deactivatedAt: row.deactivatedAt,
				invitedByName: row.invitedBy?.name ?? null,
				deactivatedByName: row.deactivatedBy?.name ?? null,
				isSelf,
				// A role change is only offered when there is another role the
				// actor could actually move them to.
				canChangeRole:
					mayAdminister &&
					assignable.filter((role) => role !== row.role).length > 0,
				canDeactivate: mayAdminister && row.status !== "DEACTIVATED",
				canReactivate: mayAdminister && (row.role === "ADMIN" || row.role === "GM") && row.status === "DEACTIVATED",
				canResendInvite: mayAdminister && (row.role === "ADMIN" || row.role === "GM") && row.status === "PENDING_ACTIVATION",
			};
		})
		.sort(
			(a, b) =>
				STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
				a.name.localeCompare(b.name),
		);

	return {
		actor,
		users,
		assignableRoles: assignable,
		canInvite: canProvision(actor.role),
	};
}

/** Counts per status, for the filter chips. Same authorization as the list. */
export async function countUsersByStatus(view?: string): Promise<Record<string, number>> {
	const actor = await getCurrentUser();
	assertCanReadUserList(actor);

	const grouped = await prisma.user.groupBy({
		by: ["status"],
		where: accountViewScope(view),
		_count: { _all: true },
	});

	const counts: Record<string, number> = {
		ALL: 0,
		PENDING_ACTIVATION: 0,
		ACTIVE: 0,
		DEACTIVATED: 0,
	};
	for (const row of grouped) {
		counts[row.status] = row._count._all;
		counts.ALL += row._count._all;
	}
	return counts;
}

/**
 * What the invite dialog needs: the roles this actor may assign, and the
 * organisations each of those roles may live in.
 *
 * 🔴 THE ROLE OPTIONS COME FROM THE MATRIX, NEVER FROM A LITERAL LIST. That is
 * the whole reason `ROLE_ASSIGNMENT_MATRIX` exists — change the policy and this
 * dialog follows without being edited.
 */
export async function getInviteContext() {
	const actor = await getCurrentUser();
	assertCanReadUserList(actor);

	const organizations = await listOrganizations();

	return {
		actor,
		assignableRoles: assignableRoles(actor.role),
		organizations: organizations.filter((org) =>
			canAdministerOrgType(
				{ role: actor.role, orgType: actor.org.type },
				org.type,
			),
		),
	};
}
