import { Suspense, type ReactNode } from "react";

import { Plus } from "lucide-react";

import { TwdSeal } from "@/components/brand";
import { LinkButton } from "@/components/link-button";
import { Toaster } from "@/components/toaster";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import { UploadTrayProvider } from "@/components/upload-tray";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";
import { listRecentProjects } from "@/lib/server/projects/queries";
import { canReadUserList } from "@/lib/user-provisioning/policy";

import { AccountMenu } from "./_components/account-menu";
import { MainNav, type NavLink } from "./_components/main-nav";
import { MobileNav } from "./_components/mobile-nav";
import { RecentProjects, type RecentProject } from "./_components/recent-projects";

/*
  Presentation only; queries and actions enforce their own authorization.

  PROJECTS ARE THE WORKSPACE (2026-11-19). Every file belongs to a project, so
  "Documents" was a second way into the same files and is gone; the projects
  most recently worked on are listed under Projects instead, the way Notion or
  ClickUp list pages, so a project created a moment ago is one click away
  without a reload. "My account" left with the account screen: appearance and
  sign-out live in the profile menu, and passwords are reset by an
  administrator.
*/
const WORKSPACE_LINKS: NavLink[] = [
	{ href: "/dashboard", label: "Dashboard", icon: "dashboard" },
	{ href: "/projects", label: "Projects", icon: "projects" },
];

/*
  How many projects the sidebar lists under Projects, newest-updated first.
  Ten rows are visible and the rest scroll inside the list (RecentProjects);
  past this cap the Projects screen is the way in.
*/
const SIDEBAR_PROJECT_LIMIT = 50;

function adminLinksFor(role: Parameters<typeof canReadUserList>[0]): NavLink[] {
	return canReadUserList(role) ? [{ href: "/users", label: "User accounts", icon: "users" }] : [];
}

function SidebarBrand() {
	return (
		<div className="header-band flex h-(--app-header-height) shrink-0 items-center gap-3 border-b px-3">
			<TwdSeal size={48} priority />
			{/*
			  The name is ONE line. It measures 166px; with the 48px seal, `px-3`
			  leaves it 172px in the 256px sidebar. Grow the seal or the padding
			  and the name breaks again.
			  Line heights are set on each size because Tailwind's text-*
			  utilities carry their own 1.5 line-height.
			*/}
			<div className="min-w-0">
				<p className="text-base/5 font-semibold tracking-tight whitespace-nowrap">Tanauan Water District</p>
				<p className="mt-1 text-xs/4 text-muted-foreground">Projects &amp; documents</p>
			</div>
		</div>
	);
}

/*
  Section labels are quiet eyebrows, not filled bars. They used to carry the
  same left rule and tinted fill as the ACTIVE link, so every screen showed
  three things that looked selected and the reader had to work out which one
  was the page they were on.
*/
function SidebarSectionLabel({ children }: { children: ReactNode }) {
	return <p className="eyebrow px-3 pb-1.5">{children}</p>;
}

function SidebarLinks({ adminLinks, recent }: { adminLinks: NavLink[]; recent: RecentProject[] }) {
	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-5">
			{/* The one creation action, first in the sidebar, as in a file manager. */}
			<LinkButton href="/projects/new" size="lg" className="press mb-6 h-11 w-full justify-start gap-2.5 px-3 shadow-sm">
				<Plus aria-hidden="true" />New project
			</LinkButton>
			<SidebarSectionLabel>Workspace</SidebarSectionLabel>
			<MainNav links={WORKSPACE_LINKS} />
			<RecentProjects projects={recent} />
			{adminLinks.length > 0 && (
				<div className="mt-8">
					<SidebarSectionLabel>Administration</SidebarSectionLabel>
					<MainNav links={adminLinks} label="Administration" />
				</div>
			)}
			<p className="mt-auto px-3 pt-8 pb-safe text-xs leading-relaxed text-muted-foreground">
				Internal use · Authorized TWD personnel only
			</p>
		</div>
	);
}

export default async function AppLayout({ children }: { children: ReactNode }) {
	const user = await getCurrentUser();
	const adminLinks = adminLinksFor(user.role);
	const recent = await listRecentProjects(SIDEBAR_PROJECT_LIMIT);
	const roleLabel = ROLE_LABELS[user.role];

	return (
		<Toaster>
		<UploadTrayProvider>
		<div className="flex min-h-dvh">
			<UnsavedChangesGuard />
			<a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:outline-3 focus:outline-ring">
				Skip to content
			</a>

			{/*
			  The sidebar's right rule starts BELOW the brand, so the brand and
			  the header beside it read as one navy band rather than two boxes.
			*/}
			<aside aria-label="Workspace sidebar" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
				<SidebarBrand />
				<div className="flex min-h-0 flex-1 flex-col border-r border-sidebar-border">
					<Suspense>
						<SidebarLinks adminLinks={adminLinks} recent={recent} />
					</Suspense>
				</div>
			</aside>

			<div className="flex min-w-0 flex-1 flex-col">
				{/*
				  The header no longer repeats "Projects & documents", which the
				  sidebar brand already says directly beside it. What it carries is
				  WHO is acting — the one fact every screen needs and no screen
				  shows — and the account panel.
				*/}
				<header className="header-band sticky top-0 z-40 border-b">
					<div className="mx-auto flex h-(--app-header-height) w-full max-w-7xl items-center gap-3 page-gutter">
						<div className="lg:hidden">
							<Suspense>
								<MobileNav>
									<SidebarBrand />
									<SidebarLinks adminLinks={adminLinks} recent={recent} />
								</MobileNav>
							</Suspense>
						</div>
						<div className="flex min-w-0 items-center gap-2 lg:hidden">
							<TwdSeal size={28} />
							<p className="text-sm font-semibold tracking-tight">
								<span className="sm:hidden">TWD</span>
								<span className="hidden sm:inline">Tanauan Water District</span>
							</p>
						</div>
						<div className="ml-auto flex min-w-0 items-center gap-3">
							<div className="hidden min-w-0 text-right sm:block">
								<p className="max-w-48 truncate text-sm font-medium">{user.name}</p>
								<p className="text-xs text-muted-foreground">{roleLabel}</p>
							</div>
							<AccountMenu name={user.name} email={user.email} />
						</div>
					</div>
				</header>

				<main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
					{children}
				</main>
			</div>
		</div>
		</UploadTrayProvider>
		</Toaster>
	);
}
