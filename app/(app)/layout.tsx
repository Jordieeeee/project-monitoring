import type { UserRole } from "@prisma/client";
import type { ReactNode } from "react";

import { TwdSeal } from "@/components/brand";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { getReviewQueueCount } from "@/lib/server/review/queries";
import { canReadUserList } from "@/lib/user-provisioning/policy";

import { AccountMenu } from "./_components/account-menu";
import { AppFooter } from "./_components/app-footer";
import { MainNav, type NavLink } from "./_components/main-nav";
import { MobileNav } from "./_components/mobile-nav";
import { SignOutButton } from "./_components/sign-out-button";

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
	/*
	  The account register. ADMIN and GM both administer it, on identical terms
	  (TWD's decision of 2026-08-06 — see `ROLE_ASSIGNMENT_MATRIX`).

	  🔴 The membership test is `canReadUserList`, not a literal role list. A
	  nav that decided this for itself would be a second copy of the policy,
	  and the copy that drifts is always the one nobody remembers exists — which
	  is exactly why widening the matrix to the GM needed no edit here.
	*/
	if (canReadUserList(role as UserRole)) {
		links.push({ href: "/users", label: "Users" });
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
			{/*
			  `relative` so the mobile disclosure panel can anchor to the band with
			  `top-full`; `px-safe` so the seal is not tucked under a landscape
			  notch. The band keeps one height at every width — a header that
			  changes height between breakpoints makes the sticky offset a moving
			  target for every screen beneath it.
			*/}
			<header className="header-band sticky top-0 z-40 border-b relative">
				{/*
				  🔴 THREE TRACKS FROM `lg`, NOT A FLEX ROW, AND THE REASON IS THE
				  MIDDLE ONE. Flexed, the navigation starts wherever the institution's
				  name happens to end, so it sits in a different place for an SLW
				  submitter (3 links) than for an administrator (5), and moves again
				  as the review count appears and disappears. `1fr auto 1fr` gives the
				  nav the centre of the BAND: the side tracks are equal by definition,
				  so the centre is centred whatever it holds and whoever is signed in.
				  Measured at 1024 and above: every role lands `offBy: 0` with the
				  full institution name uncut.

				  🔴 AND IT STARTS AT `lg`, NOT `md`, WHICH IS THE WHOLE OF THE TRADE.
				  Symmetric side tracks cost width. At 768 an administrator's five
				  links are 455px wide, which leaves each side track 108px against the
				  191px the seal and the District's name need — measured, an 83px
				  overflow that runs the name into the navigation. The flex row at
				  that width does not collide. §10 is unambiguous that the institution
				  carries this band, so where centring and the District's name cannot
				  both be had, the name wins and `md` keeps the row it has always had.
				*/}
				<div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 px-safe sm:gap-6 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:px-8">
					<div className="flex min-w-0 items-center gap-3">
						<TwdSeal size={34} priority />
						{/*
						  The full institution name needs room. Below `sm` it would
						  crowd the nav toggle off the band, so it steps down to the
						  initials — still the District, still not a logo-only header.
						*/}
						<div className="leading-tight whitespace-nowrap">
							<div className="text-sm font-semibold tracking-tight">
								<span className="hidden sm:inline">Tanauan Water District</span>
								<span className="sm:hidden">TWD</span>
							</div>
							<div className="text-xs text-muted-foreground">
								Project monitoring
							</div>
						</div>
					</div>

					{/* Centre track. Empty below `md`, where the nav is in the panel. */}
					<div className="hidden md:flex md:justify-center">
						<MainNav links={navLinksFor(user.role, reviewCount)} />
					</div>

					{/*
					  Right track, one cell at every width: the account mark at `md`
					  and above, the navigation disclosure below it. Neither is
					  `relative`, so the mobile panel still anchors to the band.

					  EVERYTHING ABOUT THE OPERATOR IS BEHIND ONE MARK. The name, role,
					  organisation, the appearance control and sign-out used to sit on
					  the band in a row, and the identity half of it only from `lg` up —
					  so at `md` the person could not see who they were signed in as at
					  all. See `account-menu.tsx` for what moving the appearance
					  switcher in there costs.
					*/}
					<div className="ml-auto flex items-center lg:ml-0 lg:justify-self-end">
						<div className="hidden md:block">
							<AccountMenu
								name={user.name}
								roleLabel={ROLE_LABELS[user.role]}
								orgName={user.org.name}
							/>
						</div>

						<div className="md:hidden">
						<MobileNav
							links={navLinksFor(user.role, reviewCount)}
							userName={user.name}
							userRole={ROLE_LABELS[user.role]}
							orgName={user.org.name}
						>
							{/*
							  🔴 THE SWITCHER IS NOT ON THE CLOSED BAND BELOW `md`. Three
							  44px targets are 136px wide, and at 375px the band is already
							  carrying the seal, the institution's name and the navigation
							  toggle — which owns the review count and must never be
							  crowded. It goes in the panel instead, beside sign-out, where
							  it has the room to stay at the full touch size.
							*/}
							<ThemeSwitcher surface="band" />
							<SignOutButton userName={user.name} />
						</MobileNav>
						</div>
					</div>
				</div>
			</header>

			<main id="main" className="flex-1">
				{children}
			</main>

			<AppFooter />
		</div>
	);
}
