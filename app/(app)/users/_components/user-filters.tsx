import type { UserRole } from "@prisma/client";
import Link from "next/link";

import { ROLE_LABELS } from "@/lib/constants";
import { USER_STATUS_LABELS } from "@/lib/user-provisioning/policy";
import { cn } from "@/lib/utils";

import { UserSearch } from "./user-search";

/**
 * Filters as URL state, in the shape `app/(app)/projects/_components/
 * status-filter.tsx` established.
 *
 * That is not minimalism for its own sake. A filtered register is something an
 * administrator sends to somebody ("here are the accounts still waiting"), and
 * a URL that carries the filter can be pasted, bookmarked, reloaded and gone
 * back to. Client-held filter state can do none of those and breaks the back
 * button on the way.
 *
 * 🔴 URL STATE DOES NOT MEAN A PAGE RELOAD. The chips are `<Link>`s, so Next
 * already navigates them on the client — only the `/users` segment re-renders
 * and the shell above it is untouched. The search box does the same thing
 * through `router.replace` (see `user-search.tsx`). Both keep the address bar
 * honest; neither rebuilds the application to change a table.
 */

const STATUS_OPTIONS = [
	"PENDING_ACTIVATION",
	"ACTIVE",
	"DEACTIVATED",
] as const;

function href(params: {
	view?: string;
	role?: string;
	status?: string;
	q?: string;
}): string {
	const search = new URLSearchParams();
	if (params.view === "historical") search.set("view", "historical");
	if (params.role && params.role !== "ALL") search.set("role", params.role);
	if (params.status && params.status !== "ALL") search.set("status", params.status);
	if (params.q) search.set("q", params.q);
	const query = search.toString();
	return query ? `/users?${query}` : "/users";
}

function Chip({
	active,
	label,
	count,
	to,
}: {
	active: boolean;
	label: string;
	count?: number;
	to: string;
}) {
	return (
		<li>
			<Link
				href={to}
				aria-current={active ? "true" : undefined}
				className={cn(
					"flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors duration-(--duration-fast)",
					"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
					active
						? "bg-card font-medium text-foreground ring-1 ring-foreground/10"
						: "text-muted-foreground hover:bg-card/60 hover:text-foreground",
				)}
			>
				{label}
				{count !== undefined && (
					<span className="num text-xs opacity-70">{count}</span>
				)}
			</Link>
		</li>
	);
}

export function UserFilters({
	view,
	role,
	status,
	q,
	counts,
	roles,
}: {
	role: string;
	status: string;
	q: string;
	counts: Record<string, number>;
	/** Every role present in the register, so the chips are never a dead end. */
	roles: readonly UserRole[];
	view: string;
}) {
	return (
		<div className="space-y-3">
			<nav aria-label="Filter accounts by status">
				<ul className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1">
					<Chip
						active={status === "ALL"}
						label="All accounts"
						count={counts.ALL}
						to={href({ view, role, q })}
					/>
					{STATUS_OPTIONS.map((option) => (
						<Chip
							key={option}
							active={status === option}
							label={USER_STATUS_LABELS[option]}
							count={counts[option]}
							to={href({ view, role, status: option, q })}
						/>
					))}
				</ul>
			</nav>

			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<nav aria-label="Filter accounts by role">
					<ul className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1">
						<Chip
							active={role === "ALL"}
							label="All roles"
							to={href({ view, status, q })}
						/>
						{roles.map((option) => (
							<Chip
								key={option}
								active={role === option}
								label={ROLE_LABELS[option]}
								to={href({ view, role: option, status, q })}
							/>
						))}
					</ul>
				</nav>

				{/*
				  Still a URL, still a real form — but it navigates on the client, so
				  searching swaps the table rather than reloading the application.
				  See `user-search.tsx`; the chips above are `<Link>`s and were
				  already soft, which is why only this control needed changing.
				*/}
				<UserSearch key={view} view={view} q={q} role={role} status={status} />
			</div>
		</div>
	);
}
