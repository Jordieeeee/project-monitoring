import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";

import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Suspense } from "react";

import { DataTable, RecordCard, RecordCardList, RowTh, Td, Th } from "@/components/data-table";
import { LinkButton } from "@/components/link-button";
import { readQuery } from "@/lib/workspace";
import { listProjectCards, listProjects, PROJECT_FILTERS, PROJECT_SORTS, PROJECTS_PER_PAGE } from "@/lib/server/projects/queries";

import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "./_components/empty-state";
import { ProjectCard } from "./_components/project-card";
import { ProjectDrawer } from "./_components/project-drawer";
import { ProjectToolbar } from "./_components/project-toolbar";
import { RestoreDeletedProject } from "./_components/restore-deleted-project";

export const metadata = { title: "Projects" };

/*
  PROJECTS — THE MAIN WORKSPACE (2026-11-19).

  Every file lives in a project, so this screen is where work starts: a grid of
  project cards (title, description, created, files, last updated) with search,
  a filter and a sort, paged at twelve. Selecting a card opens the project's
  details drawer over the list rather than leaving it, so moving between
  projects never loses the reader's place in the grid. The drawer is addressed
  by `?project=<id>`, so it can be linked and Back closes it.

  Archived projects are behind the "Show" filter, not a separate destination.
  The Admin's project trash keeps its table: it is a recovery list, read row by
  row, not a workspace.
*/
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
	const query = readQuery(await searchParams);
	if (query.trash === "1") return <ProjectTrash q={query.q} />;

	const { user, projects, total, page, pages, sort, filter } = await listProjectCards(query);
	const q = query.q ?? "";
	const keep = new URLSearchParams();
	if (q) keep.set("q", q);
	if (filter !== "current") keep.set("filter", filter);
	if (sort !== "updated") keep.set("sort", sort);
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
	const narrowed = Boolean(q) || filter !== "current";
	const first = (page - 1) * PROJECTS_PER_PAGE + 1;

	return (
		<PageShell>
			<PageHeader
				title="Projects"
				description="Every project and its files. Select a project to see its details and files."
				actions={
					<>
						{user.role === "ADMIN" && (
							<LinkButton variant="ghost" href="/projects?trash=1">
								<Trash2 aria-hidden="true" />Trash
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
				sort={sort}
				filter={filter}
				sorts={Object.fromEntries(Object.entries(PROJECT_SORTS).map(([key, value]) => [key, value.label]))}
				filters={PROJECT_FILTERS}
			/>

			{projects.length === 0 ? (
				narrowed ? (
					<EmptyState title="No projects match" action={<LinkButton href="/projects" variant="outline">Show all current projects</LinkButton>}>
						<p>{q ? `No project title or description contains “${q}”` : "There are no projects in this view"}{filter !== "current" ? ` under “${PROJECT_FILTERS[filter]}”` : ""}. Try fewer words, or another filter.</p>
					</EmptyState>
				) : (
					<EmptyState title="No projects yet" action={<LinkButton href="/projects/new"><Plus aria-hidden="true" />Create the first project</LinkButton>}>
						<p>A project holds everything about one piece of work: its description and all of its files — contracts, plans, reports and photos.</p>
					</EmptyState>
				)
			) : (
				<>
					<p className="text-sm text-muted-foreground" aria-live="polite">
						{pages > 1 ? `Showing ${first}–${first + projects.length - 1} of ${total} projects` : `${total} ${total === 1 ? "project" : "projects"}`}
					</p>
					<ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Projects">
						{projects.map((project) => (
							<li key={project.id} className="min-w-0">
								<ProjectCard project={project} href={openHref(project.id)} />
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

/** The Admin's recovery list for projects moved to trash. */
async function ProjectTrash({ q }: { q?: string }) {
	// Trash is the Administrator's recovery list. Anyone else used to be told
	// "Trash is empty", which is untrue whenever it is not, after a query of
	// every live project; they go back to Projects instead.
	if ((await getCurrentUser()).role !== "ADMIN") redirect("/projects");
	const { projects } = await listProjects({ q, trash: true });
	return (
		<PageShell>
			<PageHeader
				title="Project trash"
				description="Projects moved to trash are kept here with their files and history. Restore one to make it available again."
				breadcrumbs={[{ href: "/projects", label: "Projects" }]}
			/>
			{!projects.length ? (
				<EmptyState title="Trash is empty"><p>Projects moved to trash appear here, with their files and history, until they are restored.</p></EmptyState>
			) : (
				<>
					<RecordCardList label="Projects in trash">
						{projects.map((project) => (
							<RecordCard key={project.id} title={project.name} fields={[{ label: "Files", value: project._count.documents }]} action={<RestoreDeletedProject projectId={project.id} projectName={project.name} />} />
						))}
					</RecordCardList>
					<DataTable caption="Projects in trash, with their number of files." head={<><Th>Project</Th><Th align="right">Files</Th><Th align="right"><span className="sr-only">Actions</span></Th></>}>
						{projects.map((project) => (
							<tr key={project.id} className="border-b last:border-b-0">
								<RowTh>{project.name}</RowTh>
								<Td align="right" num>{project._count.documents}</Td>
								<Td align="right"><RestoreDeletedProject projectId={project.id} projectName={project.name} /></Td>
							</tr>
						))}
					</DataTable>
				</>
			)}
		</PageShell>
	);
}
