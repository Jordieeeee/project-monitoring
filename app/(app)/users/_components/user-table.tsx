import type { UserRole } from "@prisma/client";

import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import { StatusPill } from "@/components/status-pill";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/periods";
import type { UserListItem } from "@/lib/server/users/queries";

import { InviteAge, UserStatusBadge } from "./user-status-badge";
import { UserRowActions } from "./user-row-actions";

/**
 * The account register, in both of its shapes.
 *
 * 🔴 THE TABLE CONTRACT (CLAUDE.md §10, *Responsive*): a screen that renders a
 * `DataTable` must also render a `RecordCardList`. `DataTable` is
 * `hidden md:block` and `RecordCardList` is `md:hidden`, so exactly one is
 * visible at any width and the register is the same product on a phone as on a
 * desk. It is not a horizontal scroller: the columns a reader came for — status
 * and how long an invitation has been sitting — are the LAST ones, and those
 * are precisely what a sideways-scrolling table hides.
 *
 * COLUMN ORDER answers the questions in the order they are asked: who, what
 * may they do, where do they belong, what state is the account in, when were
 * they last here, who let them in.
 */
export function UserTable({
	users,
	assignableRoles,
}: {
	users: UserListItem[];
	assignableRoles: readonly UserRole[];
}) {
	return (
		<>
			<RecordCardList label="Every account issued in the monitoring system">
				{users.map((user) => (
					<RecordCard
						key={user.id}
						title={
							<span className="flex flex-wrap items-center gap-2">
								{user.name}
								{user.isSelf && (
									<StatusPill tone="quiet" title="This is your own account.">
										You
									</StatusPill>
								)}
							</span>
						}
						subtitle={user.email}
						badges={
							<>
								<UserStatusBadge status={user.status} />
								<StatusPill tone="quiet">{ROLE_LABELS[user.role]}</StatusPill>
							</>
						}
						fields={[
							{ label: "Organisation", value: user.orgName },
							{
								label: "Last sign-in",
								value: <LastSignIn at={user.lastLogin} />,
							},
							...(user.status === "PENDING_ACTIVATION"
								? [
										{
											label: "Invitation",
											wide: true,
											value: <InviteAge invitedAt={user.invitedAt} />,
										},
									]
								: []),
							...(user.invitedByName
								? [
										{
											label: "Invited by",
											wide: true,
											value: user.invitedByName,
										},
									]
								: []),
						]}
						note={<RowNote user={user} />}
						action={
							<UserRowActions
								user={user}
								assignableRoles={assignableRoles}
								layout="card"
							/>
						}
					/>
				))}
			</RecordCardList>

			<DataTable
				caption="Every account issued in the monitoring system, with its role, organisation, status, last sign-in and who issued it."
				head={
					<>
						<Th>Person</Th>
						<Th>Role</Th>
						<Th>Organisation</Th>
						<Th>Status</Th>
						<Th>Last sign-in</Th>
						<Th>Invited by</Th>
						<Th align="right">Actions</Th>
					</>
				}
			>
				{users.map((user) => (
					<tr
						key={user.id}
						className="border-b transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-muted/40"
					>
						<RowTh className="max-w-xs">
							<span className="flex flex-wrap items-center gap-2">
								<span className="font-medium">{user.name}</span>
								{user.isSelf && (
									<StatusPill tone="quiet" title="This is your own account.">
										You
									</StatusPill>
								)}
							</span>
							<span className="mt-0.5 block text-xs break-words text-muted-foreground">
								{user.email}
							</span>
						</RowTh>
						<Td>{ROLE_LABELS[user.role]}</Td>
						<Td muted>{user.orgName}</Td>
						<Td>
							<UserStatusBadge status={user.status} />
							{user.status === "PENDING_ACTIVATION" && (
								<span className="mt-1 block">
									<InviteAge invitedAt={user.invitedAt} />
								</span>
							)}
							<RowNote user={user} className="mt-1 block text-xs" />
						</Td>
						<Td num muted>
							<LastSignIn at={user.lastLogin} />
						</Td>
						<Td muted>{user.invitedByName ?? "—"}</Td>
						<Td align="right">
							<UserRowActions user={user} assignableRoles={assignableRoles} />
						</Td>
					</tr>
				))}
			</DataTable>
		</>
	);
}

/**
 * `lastLogin` has never been written by this codebase — nothing in the sign-in
 * path sets it. Rendering an empty cell would read as "never signed in", which
 * is a different and much stronger claim than "this system does not know". So
 * it says what is true.
 */
function LastSignIn({ at }: { at: Date | null }) {
	if (!at) {
		return (
			<span className="font-sans text-xs text-muted-foreground">
				Not recorded
			</span>
		);
	}
	return <>{formatDate(at)}</>;
}

/** One sentence qualifying the row, when there is one worth saying. */
function RowNote({
	user,
	className,
}: {
	user: UserListItem;
	className?: string;
}) {
	if (user.status === "DEACTIVATED") {
		return (
			<span className={className ?? "text-muted-foreground"}>
				Deactivated
				{user.deactivatedAt ? ` ${formatDate(user.deactivatedAt)}` : ""}
				{user.deactivatedByName ? ` by ${user.deactivatedByName}` : ""}. Their
				records remain.
			</span>
		);
	}
	return null;
}
