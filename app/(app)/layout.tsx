import type { ReactNode } from "react";

import { TwdSeal } from "@/components/brand";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { getReviewQueueCount } from "@/lib/server/review/queries";

import { MainNav, type NavLink } from "./_components/main-nav";
import { SignOutButton } from "./_components/sign-out-button";
import { ThemeToggle } from "./_components/theme-toggle";

/**
 * Reports are filed by SLW, or by an administrator on their behalf. Review is
 * TWD's side: the GM decides, and the count rides on the link so a report
 * waiting for a decision is never invisible. Other TWD roles reach the same
 * route for the approved record only.
 */
function navLinksFor(role: string, reviewCount: number): NavLink[] {
	const links: NavLink[] = [
		{ href: "/dashboard", label: "Dashboard" },
		{ href: "/projects", label: "Projects" },
	];
	if (role === "SLW_SUBMITTER" || role === "ADMIN") {
		links.push({ href: "/reports", label: "Reports" });
	}
	if (role === "GM") {
		links.push({
			href: "/review",
			label: "Review",
			count: reviewCount,
			countLabel: "awaiting review",
		});
	} else if (role === "ADMIN" || role === "TWD_VIEWER") {
		links.push({ href: "/review", label: "Approved reports" });
	}
	return links;
}

/**
 * Shell for every signed-in screen. `getCurrentUser()` here is a convenience
 * for rendering identity — it is not the authorization boundary; each query
 * and action performs its own check.
 */
export default async function AppLayout({
	children,
}: {
	children: ReactNode;
}) {
	const [user, reviewCount] = await Promise.all([
		getCurrentUser(),
		getReviewQueueCount(),
	]);

	return (
		<div className="flex min-h-full flex-col">
			<a
				href="#main"
				className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:ring-3 focus:ring-ring/50"
			>
				Skip to content
			</a>

			{/*
			  THE INSTITUTIONAL BAND. The seal of the District carries the
			  application; it is the only logo in this header, and South Luzon
			  Water's mark is deliberately absent from it. SLW is the party this
			  system monitors, not its co-owner, and two marks side by side at the
			  same size would say the opposite. The SLW mark appears where SLW is
			  the subject of the record being read — see `components/brand.tsx`.

			  `header-band` re-scopes the surface tokens for this subtree, so the
			  nav, the theme toggle and the sign-out button need no special casing.
			*/}
			<header className="header-band sticky top-0 z-40 border-b">
				<div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-6 lg:px-8">
					<div className="flex items-center gap-3">
						<TwdSeal size={34} priority />
						<div className="hidden leading-tight whitespace-nowrap sm:block">
							<div className="text-sm font-semibold tracking-tight">
								Tanauan Water District
							</div>
							<div className="text-xs text-muted-foreground">
								Project monitoring
							</div>
						</div>
					</div>
					<MainNav links={navLinksFor(user.role, reviewCount)} />
					<div className="ml-auto flex items-center gap-2">
						<div className="hidden text-right sm:block">
							<div className="text-sm leading-tight font-medium">
								{user.name}
							</div>
							<div className="text-xs leading-tight text-muted-foreground">
								{ROLE_LABELS[user.role]} · {user.org.name}
							</div>
						</div>
						<div className="ml-2 flex items-center gap-1 border-l pl-3">
							<ThemeToggle />
							<SignOutButton />
						</div>
					</div>
				</div>
			</header>

			<main id="main" className="flex-1">
				{children}
			</main>

			<footer className="mt-4 border-t py-5">
				<p className="mx-auto max-w-7xl px-6 text-xs text-muted-foreground lg:px-8">
					Tanauan Water District · Monitoring record of the water infrastructure
					works carried out by South Luzon Water
				</p>
			</footer>
		</div>
	);
}
