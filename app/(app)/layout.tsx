import type { ReactNode } from "react";

import { getCurrentUser } from "@/lib/auth";
import { APP_NAME, ROLE_LABELS } from "@/lib/constants";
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

			<header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
				<div className="mx-auto flex h-15 max-w-7xl items-center gap-6 px-6 lg:px-8">
					{/*
					  The wordmark is the institution, not a button. It stays quiet:
					  the loudest thing in this header is the count of reports waiting
					  for a decision.
					*/}
					<span className="text-sm font-semibold tracking-tight whitespace-nowrap">
						{APP_NAME}
					</span>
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
					Tanauan Water District · Project monitoring of South Luzon Water CAPEX
					works
				</p>
			</footer>
		</div>
	);
}
