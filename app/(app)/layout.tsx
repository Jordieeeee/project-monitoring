import type { ReactNode } from "react";

import { getCurrentUser } from "@/lib/auth";
import { APP_NAME, ROLE_LABELS } from "@/lib/constants";

import { MainNav, type NavLink } from "./_components/main-nav";
import { SignOutButton } from "./_components/sign-out-button";

/** Reports are filed by SLW, or by an administrator on their behalf. */
function navLinksFor(role: string): NavLink[] {
	const links: NavLink[] = [
		{ href: "/dashboard", label: "Dashboard" },
		{ href: "/projects", label: "Projects" },
	];
	if (role === "SLW_SUBMITTER" || role === "ADMIN") {
		links.push({ href: "/reports", label: "Reports" });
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
	const user = await getCurrentUser();

	return (
		<div className="flex min-h-full flex-col">
			<a
				href="#main"
				className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-3 focus:ring-ring/50"
			>
				Skip to content
			</a>

			<header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur-sm">
				<div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-6 lg:px-8">
					<span className="text-sm font-semibold tracking-tight whitespace-nowrap">
						{APP_NAME}
					</span>
					<MainNav links={navLinksFor(user.role)} />
					<div className="ml-auto flex items-center gap-4">
						<div className="hidden text-right sm:block">
							<div className="text-sm leading-tight font-medium">
								{user.name}
							</div>
							<div className="text-xs leading-tight text-muted-foreground">
								{ROLE_LABELS[user.role]} · {user.org.name}
							</div>
						</div>
						<SignOutButton />
					</div>
				</div>
			</header>

			<main id="main" className="flex-1">
				{children}
			</main>

			<footer className="border-t py-4">
				<p className="mx-auto max-w-7xl px-6 text-xs text-muted-foreground lg:px-8">
					Tanauan Water District · Project monitoring of South Luzon Water CAPEX
					works
				</p>
			</footer>
		</div>
	);
}
