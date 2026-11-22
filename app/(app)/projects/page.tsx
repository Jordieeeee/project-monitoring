import { redirect } from "next/navigation";

import { Archive, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Suspense } from "react";

import { LinkButton } from "@/components/link-button";
import { formatIsoRange } from "@/lib/calendar";
import { readQuery } from "@/lib/workspace";
import { listProjectCards, PROJECT_FILTERS, PROJECTS_PER_PAGE } from "@/lib/server/projects/queries";

import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "./_components/empty-state";
import { ProjectCard } from "./_components/project-card";
import { ProjectDrawer } from "./_components/project-drawer";
import { ProjectToolbar } from "./_components/project-toolbar";
import { RefreshButton } from "./_components/refresh-button";
import { canArchiveProject, canDeleteProject, canRestoreProject } from "@/lib/project-lifecycle";

/** Same grouping as the dashboard's figures ("2,016"), so one count never reads two ways. */
const COUNT = new Intl.NumberFormat("en-US");

export const metadata = { title: "Projects" };

/*
  PROJECTS — THE MAIN WORKSPACE (2026-11-19).

  Every file lives in a project, so this screen is where work starts: a grid of
  project cards (title, description, created, files, last updated) with search,
  and a last-updated date range, newest first, paged at twelve. Selecting a card opens the project's
  details drawer over the list rather than leaving it, so moving between
  projects never loses the reader's place in the grid. The drawer is addressed
  by `?project=<id>`, so it can be linked and Back closes it.

  Archived projects are reached from the header's Archive button
  (`?filter=ARCHIVED`), not a separate route. The toolbar's All · Ongoing ·
  Completed control (2026-11-22) narrows the main view by status.
  There is no project trash (retired 2026-11-19): a project that leaves
  day-to-day work is archived, and Restore brings it back. Old `?trash=1`
  links land on the Archive, where the former trash contents now are.
*/
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
	const query = readQuery(await searchParams);
	if (query.trash === "1") redirect("/projects?filter=ARCHIVED");

	const { user, projects, total, page, pages, filter, range } = await listProjectCards(query);
	const q = query.q ?? "";
	const keep = new URLSearchParams();
	if (q) keep.set("q", q);
	if (filter !== "current") keep.set("filter", filter);
	if (range) {
		keep.set("from", range.from);
		keep.set("to", range.to);
	}
	const pageHref = (n: number) => {
		const params = new URLSearchParams(keep);
		if (n > 1) params.set("page", String(n));
		return params.size ? `/projects?${params}` : "/projects";
	};
	const openHref = (id: string) => {
		const params = new URLSearchParams(keep);
		if (page > 1) params.set("page", String(page));
		params.set("project", id);
		return `/projects?${params}`;
	};
	const narrowed = Boolean(q) || filter !== "current" || Boolean(range);
	// Ongoing and Completed are tabs of the main view, picked in the toolbar, so
	// the title stays "Projects"; Archive and "All projects" (the dashboard's
	// total) are separate views and keep their own title and breadcrumb.
	const mainView = filter === "current" || filter === "ONGOING" || filter === "COMPLETED";
	const first = (page - 1) * PROJECTS_PER_PAGE + 1;

	return (
		<PageShell>
			{/* With no "Show" dropdown, the title is what says which view this
			    is (Archived, All projects), and the breadcrumb is the way back. */}
			<PageHeader
				title={mainView ? "Projects" : PROJECT_FILTERS[filter]}
				breadcrumbs={mainView ? undefined : [{ href: "/projects", label: "Projects" }]}
				description="Every project and its files. Select a project to see its details and files."
				actions={
					<>
						<RefreshButton />
						{filter !== "ARCHIVED" && (
							<LinkButton variant="tinted" href="/projects?filter=ARCHIVED">
								<Archive aria-hidden="true" />Archive
							</LinkButton>
						)}
						<LinkButton href="/projects/new">
							<Plus aria-hidden="true" />New project
						</LinkButton>
					</>
				}
			/>

			<ProjectToolbar
				q={q}
				filter={filter}
				from={range?.from ?? null}
				to={range?.to ?? null}
			/>

			{projects.length === 0 ? (
				narrowed ? (
					<EmptyState title="No projects match" action={<LinkButton href="/projects" variant="outline">Show all current projects</LinkButton>}>
						<p>{q ? `No project title or description contains “${q}”` : "There are no projects in this view"}{filter !== "current" ? ` under “${PROJECT_FILTERS[filter]}”` : ""}{range ? `, updated ${formatIsoRange(range.from, range.to)}` : ""}. Try fewer words or a wider date range.</p>
					</EmptyState>
				) : (
					<EmptyState title="No projects yet" action={<LinkButton href="/projects/new"><Plus aria-hidden="true" />Create the first project</LinkButton>}>
						<p>A project holds everything about one piece of work: its description and all of its files — contracts, plans, reports and photos.</p>
					</EmptyState>
				)
			) : (
				<>
					<p className="text-sm text-muted-foreground" aria-live="polite">
						{pages > 1 ? `Showing ${COUNT.format(first)}–${COUNT.format(first + projects.length - 1)} of ${COUNT.format(total)} projects` : `${COUNT.format(total)} ${total === 1 ? "project" : "projects"}`}
					</p>
					{/* Columns follow the space actually available, not the window: with the
					    project drawer open beside it (desktop) the grid narrows and must reflow
					    rather than squeeze three cards into half the width. 19rem fits a card's
					    title, its Archive button and three dates without truncating. */}
					<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-4" aria-label="Projects">
						{projects.map((project) => (
							<li key={project.id} className="min-w-0">
								<ProjectCard
									project={project}
									href={openHref(project.id)}
									action={canArchiveProject({ role: user.role, status: project.status }) ? "archive" : canRestoreProject({ role: user.role, status: project.status }) ? "restore" : null}
									canDelete={canDeleteProject({ role: user.role, status: project.status })}
								/>
							</li>
						))}
					</ul>
					{pages > 1 && (
						<nav aria-label="Project pages" className="flex items-center justify-between gap-3 border-t pt-4">
							{page > 1 ? <LinkButton variant="outline" size="sm" href={pageHref(page - 1)}><ChevronLeft aria-hidden="true" />Previous</LinkButton> : <span />}
							<span className="text-sm text-muted-foreground">Page {page} of {pages}</span>
							{page < pages ? <LinkButton variant="outline" size="sm" href={pageHref(page + 1)}>Next<ChevronRight aria-hidden="true" /></LinkButton> : <span />}
						</nav>
					)}
				</>
			)}

			<Suspense>
				<ProjectDrawer />
			</Suspense>
		</PageShell>
	);
}
