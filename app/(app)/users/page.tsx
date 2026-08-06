import type { UserRole } from "@prisma/client";

import { LinkButton } from "@/components/link-button";
import {
	countUsersByStatus,
	getInviteContext,
	listUsers,
} from "@/lib/server/users/queries";

import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "../projects/_components/empty-state";
import { InviteDialog } from "./_components/invite-dialog";
import { UserFilters } from "./_components/user-filters";
import { UserTable } from "./_components/user-table";

export const metadata = { title: "User accounts" };

const ROLE_ORDER: readonly UserRole[] = [
	"ADMIN",
	"GM",
	"TWD_VIEWER",
	"SLW_SUBMITTER",
];

/**
 * The account register.
 *
 * 🔴 AUTHORIZATION IS IN THE QUERIES, NOT HERE. `listUsers`,
 * `countUsersByStatus` and `getInviteContext` each call `getCurrentUser()` and
 * `assertCanReadUserList` for themselves, so this page cannot be the reason
 * somebody sees it — reaching the route without the right role throws before
 * anything renders. The page decides what is on screen; it never decides who
 * may be here (CLAUDE.md §7.1).
 *
 * ADMIN and GM both administer this register, on identical terms (TWD's
 * decision of 2026-08-06, recorded in `ROLE_ASSIGNMENT_MATRIX`). The read-only
 * branch below is therefore unreachable today — no role can currently read this
 * screen without being able to write to it — and is kept rather than deleted
 * because the matrix is meant to be changed: narrow it again and this page has
 * to have something to say to a reader who cannot act.
 */
export default async function UsersPage({
	searchParams,
}: {
	searchParams: Promise<{ role?: string; status?: string; q?: string }>;
}) {
	const params = await searchParams;
	const role = params.role ?? "ALL";
	const status = params.status ?? "ALL";
	const q = params.q ?? "";

	const [{ actor, users, assignableRoles, canInvite }, counts, inviteContext] =
		await Promise.all([
			listUsers({ role, status, q }),
			countUsersByStatus(),
			getInviteContext(),
		]);

	const registerIsEmpty = counts.ALL === 0;

	const inviteAction = canInvite ? (
		<InviteDialog
			assignableRoles={assignableRoles}
			organizations={inviteContext.organizations}
		/>
	) : null;

	return (
		<PageShell>
			<PageHeader
				title="User accounts"
				description={
					canInvite
						? "Every account issued for the monitoring system. Accounts are invited by email — nobody sets another person’s password, and nothing here is ever deleted."
						: "Every account issued for the monitoring system. Your access is read-only; accounts are issued and withdrawn by an administrator."
				}
				actions={inviteAction}
			/>

			{!registerIsEmpty && (
				<UserFilters
					role={role}
					status={status}
					q={q}
					counts={counts}
					roles={ROLE_ORDER}
				/>
			)}

			{registerIsEmpty ? (
				/*
				  Unreachable in practice — the actor reading this screen is
				  themselves a row — but written rather than left to render an
				  empty table if the register is ever read before it is seeded.
				*/
				<EmptyState title="No accounts yet" action={inviteAction}>
					<p>
						Accounts are issued by invitation. The invited person receives a link
						and chooses their own password.
					</p>
				</EmptyState>
			) : users.length === 0 ? (
				<EmptyState
					title="No accounts match this filter"
					action={
						<LinkButton href="/users" variant="outline">
							Show all accounts
						</LinkButton>
					}
				>
					<p>
						There {counts.ALL === 1 ? "is" : "are"} {counts.ALL} account
						{counts.ALL === 1 ? "" : "s"} in the register, but none matching
						{q.trim() ? ` “${q.trim()}”` : " this filter"}.
					</p>
				</EmptyState>
			) : (
				<UserTable users={users} assignableRoles={assignableRoles} />
			)}

			<p className="border-t pt-5 text-xs leading-relaxed text-muted-foreground text-pretty">
				Accounts are never deleted. Withdrawing access deactivates an account and
				ends its sessions immediately, while leaving every report, review
				decision and audit entry attached to the person who made it. Every
				action on this screen is recorded against {actor.name}.
			</p>
		</PageShell>
	);
}
