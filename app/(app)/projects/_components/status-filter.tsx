import Link from "next/link";
import type { ProjectStatus } from "@prisma/client";

import { PROJECT_STATUS_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * Status filter as links, not a client-side control: the filter is part of the
 * URL, so it survives refresh, back and bookmarking, and ships no JavaScript.
 */
export function StatusFilter({
	statuses,
	active,
	counts,
  q,
}: {
	statuses: ProjectStatus[];
	active: string;
	counts: Record<string, number>;
  q?: string;
}) {
	const options = [
		{ value: "ALL", label: "All projects" },
		...statuses.map((status) => ({
			value: status as string,
			label: PROJECT_STATUS_LABELS[status],
		})),
	];

	return (
		<nav aria-label="Filter projects by status">
			<ul className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1">
				{options.map((option) => {
					const isActive = option.value === active;
					return (
						<li key={option.value}>
							<Link
								href={
									`/projects?${new URLSearchParams({ ...(option.value !== "ALL" ? { status: option.value } : {}), ...(q ? { q } : {}) })}`
								}
								aria-current={isActive ? "true" : undefined}
								className={cn(
									"flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors duration-(--duration-fast)",
									"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
									isActive
										? "bg-card font-medium text-foreground ring-1 ring-foreground/10"
										: "text-muted-foreground hover:bg-card/60 hover:text-foreground",
								)}
							>
								{option.label}
								<span className="num text-xs opacity-70">
									{counts[option.value] ?? 0}
								</span>
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
