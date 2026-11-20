import { LiveSearch } from "@/components/live-search";
import { LinkButton } from "@/components/link-button";
import { listUsers } from "@/lib/server/users/queries";

import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "../projects/_components/empty-state";
import { UserFormDialog } from "./_components/user-form-dialog";
import { UserTable } from "./_components/user-table";

export const metadata = { title: "User accounts" };

/**
 * USER ACCOUNTS (simplified 2026-11-19): one list, "+ New user", Edit and
 * Delete. The Historical tab, invitations and one-time setup codes are gone
 * from the screen — an administrator now types a temporary password that the
 * person must replace at first sign-in.
 *
 * 🔴 AUTHORIZATION IS IN THE QUERY AND THE ACTIONS, NOT HERE. `listUsers` and
 * every action call `getCurrentUser()` and the policy guards themselves, so
 * reaching this route without the right role throws before anything renders.
 */
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
	const q = (await searchParams).q ?? "";
	const { actor, users, total, removed, assignableRoles, canCreate } = await listUsers({ q });
	const newUser = canCreate ? <UserFormDialog assignableRoles={assignableRoles} /> : null;

	return (
		<PageShell>
			<PageHeader
				title="User accounts"
				description="Everyone who can sign in to this system, and what they can do."
				actions={newUser}
			/>

			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<LiveSearch path="/users" q={q} label="Search users" placeholder="Search by name, username or email" className="w-full sm:max-w-sm" />
				<p className="text-sm text-muted-foreground">
					{q ? `${users.length} of ${total}` : total} {total === 1 ? "user" : "users"}
				</p>
			</div>

			{users.length === 0 ? (
				<EmptyState
					title={q ? "No users match" : "No users yet"}
					action={q ? <LinkButton href="/users" variant="outline">Clear search</LinkButton> : newUser}
				>
					<p>{q ? `Nobody’s name, username or email contains “${q}”.` : "Create an account for each person who needs to sign in."}</p>
				</EmptyState>
			) : (
				<UserTable users={users} assignableRoles={assignableRoles} />
			)}

			<p className="border-t pt-5 text-xs leading-relaxed text-muted-foreground text-pretty">
				<span className="font-medium text-foreground">Administrators</span> and <span className="font-medium text-foreground">Finance</span> manage projects, files and users.{" "}
				<span className="font-medium text-foreground">General Managers</span> create projects, upload files and manage users.
				Deleting someone who has used the system only removes their access — their name stays on their past work
				{removed > 0 ? ` (${removed} removed ${removed === 1 ? "account is" : "accounts are"} kept for the record)` : ""}.
				Every change here is recorded against {actor.name}.
			</p>
		</PageShell>
	);
}
