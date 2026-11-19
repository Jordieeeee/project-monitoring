import "server-only";

import type { Prisma, UserRole } from "@prisma/client";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { assignableRoles, canAdministerOrgType, canProvision } from "@/lib/user-provisioning/policy";

import { assertCanReadUserList } from "./authz";
import { INTERNAL_ROLES } from "@/lib/internal-access";

/**
 * Reads for the account register. No mutations live in this file.
 *
 * 🔴 EVERY READ AUTHORIZES ITSELF. `assertCanReadUserList` runs before any
 * query, so a direct call from anywhere — a route handler, another action, a
 * forged request — is answered the same way the screen would be. The screen
 * hiding a button is never the check (CLAUDE.md §7.1).
 *
 * SIMPLIFIED 2026-11-19. The register lists the people who can use the system:
 * TWD Administrators and General Managers whose access has not been removed.
 * Retired SLW/viewer accounts and removed accounts are kept in the database so
 * their past work stays attributed, but they are not people anyone manages any
 * more, so they no longer have a tab of their own.
 */

export type UserListItem = {
	id: string;
	name: string;
	username: string;
	email: string;
	role: UserRole;
	lastLogin: Date | null;
	createdAt: Date;
	/** Signed in with a temporary password that has not yet been replaced. */
	mustChangePassword: boolean;
	/** Invited under the old code flow and never signed in. */
	pendingSetup: boolean;
	isSelf: boolean;
	/** Whether Delete would erase the row (no records) or only remove access. */
	hasRecords: boolean;
	canEdit: boolean;
	canDelete: boolean;
};

const MANAGED: Prisma.UserWhereInput = {
	role: { in: [...INTERNAL_ROLES] },
	org: { type: "TWD" },
	status: { not: "DEACTIVATED" },
};

const RECORD_COUNTS = {
	usersInvited: true,
	usersDeactivated: true,
	documentsUploaded: true,
	documentsDeleted: true,
	projectsResponsible: true,
	milestonesResponsible: true,
	projectsDeleted: true,
	projectsCreated: true,
	reportsSubmitted: true,
	attachmentsUploaded: true,
	reviewActions: true,
	activityLogs: true,
	accountCodesIssued: true,
} satisfies Prisma.UserCountOutputTypeSelect;

export async function listUsers(options: { q?: string } = {}) {
	const actor = await getCurrentUser();
	assertCanReadUserList(actor);

	// Prisma's `contains` is a LIKE, so a typed `%` or `_` would match everything.
	const search = options.q?.trim().slice(0, 120).replace(/[\\%_]/g, (character) => `\\${character}`);
	const where: Prisma.UserWhereInput = search
		? {
				AND: [
					MANAGED,
					{
						OR: [
							{ name: { contains: search, mode: "insensitive" } },
							{ username: { contains: search, mode: "insensitive" } },
							{ email: { contains: search, mode: "insensitive" } },
						],
					},
				],
			}
		: MANAGED;

	const [rows, total, removed] = await Promise.all([
		prisma.user.findMany({
			where,
			orderBy: [{ name: "asc" }, { id: "asc" }],
			select: {
				id: true,
				name: true,
				username: true,
				email: true,
				role: true,
				status: true,
				lastLogin: true,
				createdAt: true,
				mustChangePassword: true,
				org: { select: { type: true } },
				_count: { select: RECORD_COUNTS },
			},
		}),
		prisma.user.count({ where: MANAGED }),
		prisma.user.count({ where: { role: { in: [...INTERNAL_ROLES] }, org: { type: "TWD" }, status: "DEACTIVATED" } }),
	]);

	const users: UserListItem[] = rows.map((row) => {
		const isSelf = row.id === actor.id;
		// Re-derived in every action; here it only decides whether a control renders.
		const mayAdminister = canProvision(actor.role) && canAdministerOrgType({ role: actor.role, orgType: actor.org.type }, row.org.type);
		return {
			id: row.id,
			name: row.name,
			username: row.username,
			email: row.email,
			role: row.role,
			lastLogin: row.lastLogin,
			createdAt: row.createdAt,
			mustChangePassword: row.mustChangePassword,
			pendingSetup: row.status === "PENDING_ACTIVATION",
			isSelf,
			hasRecords: Object.values(row._count).some((count) => count > 0),
			canEdit: mayAdminister,
			canDelete: mayAdminister && !isSelf,
		};
	});

	return { actor, users, total, removed, assignableRoles: assignableRoles(actor.role), canCreate: canProvision(actor.role) };
}
