import type { UserRole } from "@prisma/client";

import { DataTable, RecordCard, RecordCardList, RowTh, Td, Th } from "@/components/data-table";
import { StatusPill } from "@/components/status-pill";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/periods";
import type { UserListItem } from "@/lib/server/users/queries";

import { DeleteUserDialog } from "./delete-user-dialog";
import { UserFormDialog } from "./user-form-dialog";

/** Only states that ask something of a person get a pill; "Active" is the default and says nothing. */
function AccountNote({ user }: { user: UserListItem }) {
	if (user.mustChangePassword) return <StatusPill tone="returned">Temporary password</StatusPill>;
	if (user.pendingSetup) return <StatusPill tone="returned">Never signed in</StatusPill>;
	return null;
}

function Initials({ name }: { name: string }) {
	const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("");
	return (
		<span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
			{letters || "?"}
		</span>
	);
}

function NameCell({ user }: { user: UserListItem }) {
	return (
		<span className="flex items-center gap-3">
			<Initials name={user.name} />
			<span className="min-w-0">
				<span className="block font-medium break-words">
					{user.name}
					{user.isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
				</span>
				<span className="block text-xs font-normal text-muted-foreground">@{user.username}</span>
			</span>
		</span>
	);
}

function Actions({ user, assignableRoles }: { user: UserListItem; assignableRoles: readonly UserRole[] }) {
	return (
		<div className="flex justify-end gap-1">
			{user.canEdit && <UserFormDialog user={user} assignableRoles={assignableRoles} />}
			{user.canDelete && <DeleteUserDialog user={user} />}
		</div>
	);
}

export function UserTable({ users, assignableRoles }: { users: UserListItem[]; assignableRoles: readonly UserRole[] }) {
	return (
		<>
			<RecordCardList label="User accounts">
				{users.map((user) => (
					<RecordCard
						key={user.id}
						title={<NameCell user={user} />}
						badges={<AccountNote user={user} />}
						fields={[
							{ label: "Role", value: ROLE_LABELS[user.role] },
							{ label: "Last sign-in", value: user.lastLogin ? formatDateTime(user.lastLogin) : "Never" },
							{ label: "Email", value: <span className="break-all">{user.email}</span>, wide: true },
						]}
						action={user.canEdit || user.canDelete ? <Actions user={user} assignableRoles={assignableRoles} /> : undefined}
					/>
				))}
			</RecordCardList>
			<DataTable
				caption="User accounts, with username, email address, role and last sign-in."
				head={
					<>
						<Th>Name</Th>
						<Th>Email</Th>
						<Th>Role</Th>
						<Th>Last sign-in</Th>
						<Th align="right"><span className="sr-only">Actions</span></Th>
					</>
				}
			>
				{users.map((user) => (
					<tr key={user.id} className="border-b transition-colors last:border-b-0 hover:bg-muted/40">
						<RowTh><NameCell user={user} /></RowTh>
						<Td><span className="break-all">{user.email}</span></Td>
						<Td>
							<span className="flex flex-wrap items-center gap-2">
								{ROLE_LABELS[user.role]}
								<AccountNote user={user} />
							</span>
						</Td>
						<Td>{user.lastLogin ? <span className="num text-sm">{formatDateTime(user.lastLogin)}</span> : <span className="text-muted-foreground">Never</span>}</Td>
						<Td align="right"><Actions user={user} assignableRoles={assignableRoles} /></Td>
					</tr>
				))}
			</DataTable>
		</>
	);
}
