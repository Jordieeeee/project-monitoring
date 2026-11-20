"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

import { ProjectDrawerLink, PROJECTS_PATH } from "./project-drawer-link";

export type RecentProject = { id: string; name: string };

/**
 * The projects most recently worked on, under the Projects link. Each opens the
 * project's details drawer on the Projects screen; the one whose drawer is open
 * is marked current. Refreshed with the layout, so a project created a moment
 * ago appears here without a reload.
 *
 * At most TEN rows are visible; the rest scroll inside the list, so a long
 * portfolio never pushes Administration off the sidebar. The height is ten
 * rows (36px each, 2px gaps) plus the list's 4px top and bottom padding, so
 * the tenth row ends exactly at the edge (measured: 386px box, 36px rows).
 * The open project is scrolled into view.
 */
export function RecentProjects({ projects }: { projects: RecentProject[] }) {
	const pathname = usePathname();
	const open = useSearchParams().get("project");
	const listRef = useRef<HTMLUListElement>(null);
	useEffect(() => {
		listRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
	}, [open, pathname]);
	if (!projects.length) return null;
	return (
		<nav aria-label="Recent projects" className="mt-1 ml-[1.375rem] border-l pl-2">
			<ul
				ref={listRef}
				className="flex max-h-[calc(10*2.25rem+9*0.125rem+0.5rem)] flex-col gap-0.5 overflow-y-auto overscroll-contain py-1 [scrollbar-width:thin]"
			>
				{projects.map((project) => {
					const current = pathname === PROJECTS_PATH && open === project.id;
					return (
						<li key={project.id} className="shrink-0">
							<ProjectDrawerLink
								projectId={project.id}
								href={`${PROJECTS_PATH}?project=${encodeURIComponent(project.id)}`}
								aria-current={current ? "page" : undefined}
								title={project.name}
								className={cn(
									"block min-h-9 truncate rounded-md px-2.5 py-2 text-[0.8125rem] transition-colors duration-(--duration-fast) focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
									current ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
								)}
							>
								{project.name}
							</ProjectDrawerLink>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
