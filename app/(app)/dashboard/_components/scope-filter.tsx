import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * Archived projects are out of the portfolio by default and one link away.
 *
 * A link, not a client control, for the same reason the registry filter is one:
 * the scope belongs in the URL, so it survives refresh, back and bookmarking,
 * and ships no JavaScript.
 */
export function ScopeFilter({ includeArchived }: { includeArchived: boolean }) {
	const options = [
		{ value: false, label: "Active projects", href: "/dashboard" },
		{ value: true, label: "Include archived", href: "/dashboard?archived=1" },
	];

	return (
		<nav aria-label="Filter the portfolio by project lifecycle">
			<ul className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1">
				{options.map((option) => {
					const isActive = option.value === includeArchived;
					return (
						<li key={option.label}>
							<Link
								href={option.href}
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
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
