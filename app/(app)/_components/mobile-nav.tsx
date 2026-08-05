"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { cn } from "@/lib/utils";

import type { NavLink } from "./main-nav";

/**
 * Navigation below `md`, where the horizontal nav does not fit beside the seal.
 *
 * DESIGN NOTES, each of which is a decision rather than a default:
 *
 *  - 🔴 THE REVIEW COUNT IS ON THE TOGGLE. A report waiting for the General
 *    Manager's decision must never become invisible because the screen got
 *    smaller — that is the one thing this product exists to prevent. When any
 *    link carries a count, the closed hamburger carries it too, with the
 *    total read out in its accessible name, so the badge is not the only
 *    carrier of the fact.
 *
 *  - IT IS A DISCLOSURE, NOT A MODAL. The panel pushes the page down rather
 *    than covering it, so there is nothing to trap focus inside and no
 *    scroll-locking to get wrong. Escape closes it, the toggle keeps
 *    `aria-expanded`/`aria-controls`, and a route change closes it — otherwise
 *    tapping a link leaves the menu hanging open over the page you asked for.
 *
 *  - IDENTITY LIVES HERE. On desktop the signed-in name, role and organisation
 *    sit in the header; there is no room for them at 375px, so they move into
 *    the panel above the sign-out control rather than being dropped. Knowing
 *    which account you are acting as matters in a system whose whole claim is
 *    that every action is attributable.
 *
 *  - Every row is `min-h-11` — 44px, the touch floor.
 */
export function MobileNav({
	links,
	userName,
	userRole,
	orgName,
	children,
}: {
	links: NavLink[];
	userName: string;
	userRole: string;
	orgName: string;
	/** Theme toggle and sign-out, rendered inside the panel. */
	children: React.ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const pathname = usePathname();
	const panelId = useId();

	// A tapped link has already navigated; leaving the panel open would cover
	// the screen the user just asked for.
	useEffect(() => {
		setOpen(false);
	}, [pathname]);

	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);

	const outstanding = links.reduce((total, link) => total + (link.count ?? 0), 0);

	return (
		<div className="md:hidden">
			<button
				type="button"
				onClick={() => setOpen((value) => !value)}
				aria-expanded={open}
				aria-controls={panelId}
				aria-label={
					outstanding > 0
						? `${open ? "Close" : "Open"} menu (${outstanding} awaiting review)`
						: `${open ? "Close" : "Open"} menu`
				}
				className="relative inline-flex size-11 items-center justify-center rounded-lg transition-colors duration-(--duration-fast) hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
			>
				{open ? (
					<X aria-hidden="true" className="size-5" />
				) : (
					<Menu aria-hidden="true" className="size-5" />
				)}
				{outstanding > 0 && !open && (
					<span
						aria-hidden="true"
						className="num absolute top-1.5 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-header-foreground px-1 text-[0.625rem] font-semibold text-header"
					>
						{outstanding}
					</span>
				)}
			</button>

			{open && (
				<div
					id={panelId}
					className="absolute inset-x-0 top-full border-b border-header-border bg-header px-4 pb-4 shadow-lg"
				>
					<nav aria-label="Main" className="py-2">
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
										"flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 text-[0.9375rem] transition-colors duration-(--duration-fast)",
										"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
										isActive
											? "bg-muted font-medium text-foreground"
											: "text-muted-foreground",
									)}
								>
									{link.label}
									{count > 0 && (
										<span className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-header-foreground px-1.5 text-[0.6875rem] font-semibold text-header">
											{count}
											<span className="sr-only">
												{" "}
												{link.countLabel ?? "outstanding"}
											</span>
										</span>
									)}
								</Link>
							);
						})}
					</nav>

					<div className="mt-2 border-t border-header-border pt-3">
						<div className="px-3 text-sm leading-tight font-medium">
							{userName}
						</div>
						<div className="mt-0.5 px-3 text-xs leading-tight text-muted-foreground">
							{userRole} · {orgName}
						</div>
						<div className="mt-3 flex items-center gap-2 px-3">{children}</div>
					</div>
				</div>
			)}
		</div>
	);
}
