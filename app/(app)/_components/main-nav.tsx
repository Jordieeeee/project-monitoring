"use client";

import { Archive, Files, FolderKanban, LayoutDashboard, Settings, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { mainLinkActive } from "@/lib/workspace";
import { cn } from "@/lib/utils";

const NAV_ICONS = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  documents: Files,
  archive: Archive,
  settings: Settings,
  users: Users,
};

export type NavLink = {
  href: string;
  label: string;
  icon?: keyof typeof NAV_ICONS;
  count?: number;
  countLabel?: string;
};

/** Shared vertical navigation for the desktop sidebar and mobile drawer. */
export function MainNav({ links, label = "Main" }: { links: NavLink[]; label?: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  return (
    <nav aria-label={label} className="flex flex-col gap-1">
      {links.map((link) => {
        const isActive = mainLinkActive(link.href, pathname, search);
        const count = link.count ?? 0;
        const Icon = link.icon ? NAV_ICONS[link.icon] : undefined;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-md border-l-3 border-transparent px-3 py-2.5 text-sm font-medium transition-colors duration-(--duration-fast)",
              "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
              isActive ? "border-sidebar-primary bg-sidebar-primary text-sidebar-primary-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            {Icon && <Icon aria-hidden="true" className={cn("size-[1.125rem] shrink-0", !isActive && "text-(--twd-muted) dark:text-muted-foreground")} />}
            <span className="min-w-0 flex-1">{link.label}</span>
            {count > 0 && <>
              <span aria-hidden="true" className="num inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sidebar-primary px-1.5 text-[0.6875rem] font-semibold text-sidebar-primary-foreground">{count}</span>
              <span className="sr-only">({count} {link.countLabel ?? "outstanding"})</span>
            </>}
          </Link>
        );
      })}
    </nav>
  );
}
