"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

export type NavLink = { href: string; label: string };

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
				return (
					<Link
						key={link.href}
						href={link.href}
						aria-current={isActive ? "page" : undefined}
						className={cn(
							"rounded-md px-3 py-1.5 text-sm transition-colors",
							"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
							isActive
								? "bg-muted font-medium text-foreground"
								: "text-muted-foreground hover:text-foreground",
						)}
					>
						{link.label}
					</Link>
				);
			})}
		</nav>
	);
}
