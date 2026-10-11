import Link from "next/link";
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
	searchParams: Promise<{ view?: string; role?: string; status?: string; q?: string }>;
}) {
	const params = await searchParams;
	const historical = params.view === "historical" || (!params.view && ["TWD_VIEWER", "SLW_SUBMITTER"].includes(params.role ?? ""));
    const view = historical ? "historical" : "internal";
    const role = !historical && ["TWD_VIEWER", "SLW_SUBMITTER"].includes(params.role ?? "") ? "ALL" : params.role ?? "ALL";
	const status = params.status ?? "ALL";
	const q = params.q ?? "";

	const [{ actor, users, assignableRoles, canInvite }, counts, inviteContext] =
		await Promise.all([
			listUsers({ view, role, status, q }),
			countUsersByStatus(view),
			getInviteContext(),
		]);

	const registerIsEmpty = counts.ALL === 0;

	const inviteAction = canInvite && !historical ? (
		<InviteDialog
			assignableRoles={assignableRoles}
			organizations={inviteContext.organizations}
		/>
	) : null;

	return (
		<PageShell>
			<PageHeader
				title={historical ? "Historical accounts" : "User accounts"}
                description={historical ? "Previous accounts retained with their original records. Historical roles have no application access." : "Manage authorized TWD General Manager and Administrator accounts."}
				actions={inviteAction}
			/>

            <nav aria-label="Account register views" className="flex gap-4 border-b pb-3 text-sm">
                <Link href="/users" aria-current={!historical ? "page" : undefined} className={!historical ? "font-semibold underline underline-offset-4" : "text-muted-foreground hover:underline"}>TWD accounts</Link>
                <Link href="/users?view=historical" aria-current={historical ? "page" : undefined} className={historical ? "font-semibold underline underline-offset-4" : "text-muted-foreground hover:underline"}>Historical accounts</Link>
            </nav>

            {!registerIsEmpty && (
				<UserFilters
                    view={view}
					role={role}
					status={status}
					q={q}
					counts={counts}
					roles={historical ? ROLE_ORDER : ["ADMIN", "GM"]}
				/>
			)}

			{registerIsEmpty ? (
				/*
				  Unreachable in practice — the actor reading this screen is
				  themselves a row — but written rather than left to render an
				  empty table if the register is ever read before it is seeded.
				*/
				<EmptyState title={historical ? "No historical accounts" : "No accounts yet"} action={inviteAction}>
					<p>
						{historical ? "No previous accounts are stored in this register." : "Accounts are issued by invitation. The invited person receives a link and chooses their own password."}
					</p>
				</EmptyState>
			) : users.length === 0 ? (
				<EmptyState
					title="No accounts match this filter"
					action={
						<LinkButton href={historical ? "/users?view=historical" : "/users"} variant="outline">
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
