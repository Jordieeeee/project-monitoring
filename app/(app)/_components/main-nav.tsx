"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

export type NavLink = {
	href: string;
	label: string;
	/** Outstanding items behind this link. Rendered only when above zero. */
	count?: number;
	/** Read out with the count, e.g. "awaiting review". */
	countLabel?: string;
};

/**
 * Links are chosen server-side from the signed-in role: a role never sees a
 * link to a screen that has nothing for it.
 */
export function MainNav({ links }: { links: NavLink[] }) {
	const pathname = usePathname();

	return (
		<nav aria-label="Main" className="flex items-center gap-1">
			{links.map((link) => {
				const isActive =
					pathname === link.href || pathname.startsWith(`${link.href}/`);
				const count = link.count ?? 0;
				return (
					<Link
						key={link.href}
						href={link.href}
						aria-current={isActive ? "page" : undefined}
						className={cn(
							"flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors duration-(--duration-fast)",
							"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
							isActive
								? "bg-muted font-medium text-foreground"
								: "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
						)}
					>
						{link.label}
						{count > 0 && (
							<>
								<span
									aria-hidden="true"
									className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-status-ongoing px-1.5 text-[0.6875rem] font-semibold text-status-ongoing-foreground"
								>
									{count}
								</span>
								<span className="sr-only">
									({count} {link.countLabel ?? "outstanding"})
								</span>
							</>
						)}
					</Link>
				);
			})}
		</nav>
	);
}
