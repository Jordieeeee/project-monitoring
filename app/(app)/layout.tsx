import { Suspense, type ReactNode } from "react";
import { FolderKanban, Settings } from "lucide-react";

import { TwdSeal } from "@/components/brand";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import { getCurrentUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/constants";

import { AccountMenu } from "./_components/account-menu";
import { AppFooter } from "./_components/app-footer";
import { MainNav, type NavLink } from "./_components/main-nav";
import { MobileNav } from "./_components/mobile-nav";

/** Presentation only; queries and actions enforce their own authorization. */
function navLinksFor(): NavLink[] {
  return [
    { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
    { href: "/projects", label: "Projects", icon: "projects" },
    { href: "/documents", label: "Documents", icon: "documents" },
    { href: "/projects?status=ARCHIVED", label: "Project Archive", icon: "archive" },
  ];
}

const ACCOUNT_LINKS: NavLink[] = [
  { href: "/account", label: "Account settings", icon: "settings" },
  { href: "/users", label: "Account management", icon: "users" },
];

function SidebarBrand() {
  return (
    <div className="header-band flex h-(--app-header-height) shrink-0 items-center gap-3 border-b px-5">
      <TwdSeal size={40} priority />
      <div className="min-w-0 leading-tight">
        <p className="text-base font-semibold tracking-tight">Tanauan Water District</p>
        <p className="mt-1 text-xs text-muted-foreground">Projects &amp; documents</p>
      </div>
    </div>
  );
}

function SidebarLinks({ links }: { links: NavLink[] }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-5">
      <p className="mb-1 flex min-h-9 items-center gap-2 rounded-lg border-l-3 border-sidebar-primary bg-sidebar-accent px-3 text-xs font-semibold tracking-wider text-sidebar-accent-foreground uppercase">
        <FolderKanban aria-hidden="true" className="size-4 shrink-0" />Workspace
      </p>
      <MainNav links={links} />
      <div className="mt-auto pt-8">
        <p className="mb-1 flex min-h-9 items-center gap-2 rounded-lg border-l-3 border-sidebar-primary bg-sidebar-accent px-3 text-xs font-semibold tracking-wider text-sidebar-accent-foreground uppercase">
          <Settings aria-hidden="true" className="size-4 shrink-0" />Administration
        </p>
        <MainNav links={ACCOUNT_LINKS} label="Administration" />
        <p className="px-3 pt-5 pb-safe text-xs leading-relaxed text-muted-foreground">Internal use · Authorized TWD personnel only</p>
      </div>
    </div>
  );
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  const links = navLinksFor();
  const roleLabel = ROLE_LABELS[user.role];

  return (
    <div className="flex min-h-dvh">
      <UnsavedChangesGuard />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:outline-3 focus:outline-ring">
        Skip to content
      </a>

      <aside aria-label="Workspace sidebar" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <SidebarBrand />
        <Suspense><SidebarLinks links={links} /></Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="header-band sticky top-0 z-40 border-b">
          <div className="mx-auto flex h-(--app-header-height) w-full max-w-7xl items-center gap-3 page-gutter">
            <div className="lg:hidden">
              <Suspense><MobileNav>
                <SidebarBrand />
                <SidebarLinks links={links} />
              </MobileNav></Suspense>
            </div>
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <TwdSeal size={28} />
              <p className="text-sm font-semibold tracking-tight"><span className="sm:hidden">TWD</span><span className="hidden sm:inline">Tanauan Water District</span></p>
            </div>
            <p className="hidden text-sm font-medium lg:block">Projects &amp; documents</p>
            <div className="ml-auto flex min-w-0 items-center gap-3">
              <div className="hidden min-w-0 text-right sm:block">
                <p className="max-w-48 truncate text-sm font-medium">{user.name}</p>
                <p className="text-xs text-muted-foreground">{roleLabel}</p>
              </div>
              <AccountMenu name={user.name} roleLabel={roleLabel} orgName={user.org.name} />
            </div>
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">{children}</main>
        <AppFooter />
      </div>
    </div>
  );
}
