import Link from "next/link";
import Form from "next/form";
import { readQuery } from "@/lib/workspace";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { DataTable, RecordCard, RecordCardList, RowTh, Td, Th } from "@/components/data-table";
import { canArchiveProject, canChangeProjectLifecycle, canRestoreProject } from "@/lib/project-lifecycle";
import { formatDate } from "@/lib/periods";
import { countProjectsByStatus, listProjects, visibleStatusesFor } from "@/lib/server/projects/queries";
import { LinkButton } from "@/components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
import { ArchiveProjectDialog } from "./_components/archive-project-dialog";
import { EmptyState } from "./_components/empty-state";
import { ProjectStatusBadge } from "./_components/project-status-badge";
import { RestoreProjectDialog } from "./_components/restore-project-dialog";
import { DeleteProjectDialog } from "./_components/delete-project-dialog";
import { RestoreDeletedProject } from "./_components/restore-deleted-project";
import { StatusFilter } from "./_components/status-filter";
export const metadata = { title: "Projects" };
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; trash?: string }> }) {
  const { status, q, trash: requestedTrash } = readQuery(await searchParams);
  const [{ user, projects }, counts] = await Promise.all([
    listProjects({ status, q, trash: requestedTrash === "1" }),
    countProjectsByStatus(),
  ]);
  const trash = requestedTrash === "1" && user.role === "ADMIN";
  const canRetire = canChangeProjectLifecycle(user.role);
  function actions(project: typeof projects[number]) {
    if (trash) return <RestoreDeletedProject projectId={project.id} projectName={project.name} />;
    const subject = { role: user.role, status: project.status };
    return <div className="relative z-10 flex flex-wrap justify-end gap-2">
      <LinkButton size="sm" variant="outline" href={`/projects/${project.id}?tab=documents`}>Documents</LinkButton>
      {canArchiveProject(subject) && <ArchiveProjectDialog projectId={project.id} projectName={project.name} label="Archive" size="sm" />}
      {canRestoreProject(subject) && <RestoreProjectDialog projectId={project.id} projectName={project.name} label="Restore" size="sm" />}
      {user.role === "ADMIN" && <DeleteProjectDialog projectId={project.id} projectName={project.name} />}
    </div>;
  }
  return <PageShell>
    <PageHeader title={trash ? "Project Trash" : status === "ARCHIVED" ? "Project Archive" : "Projects"} description={trash ? "Deleted projects are retained here. Restore a project to make its documents and history accessible again." : "Projects and their documents. Uploads create a new project when its exact title is not already registered."} actions={<div className="flex flex-wrap gap-2">{trash ? <LinkButton variant="outline" href="/projects">Back to projects</LinkButton> : <><LinkButton href="/documents?upload=1">Upload document</LinkButton>{user.role === "ADMIN" && <><LinkButton variant="outline" href="/projects?trash=1">Project Trash</LinkButton></>}</>}</div>} />
    <Form action="/projects" className="flex flex-wrap items-end gap-3">
      {trash && <input type="hidden" name="trash" value="1" />}
      {!trash && status && <input type="hidden" name="status" value={status} />}
      <label className="min-w-0 flex-1 text-sm">Search projects<SearchInput className="mt-2" name="q" query={q} placeholder="Project, location or contractor" maxLength={180} /></label><Button type="submit" variant="outline">Search</Button>
    </Form>
    {!trash && !!counts.ALL && <StatusFilter statuses={visibleStatusesFor(user.role)} active={status ?? "ALL"} counts={counts} q={q} />}
    {!projects.length ? trash ? <EmptyState title="No deleted projects"><p>Deleted projects will appear here until restored.</p></EmptyState> : <EmptyState title={counts.ALL ? "No projects match this filter" : "No projects yet"} action={<LinkButton href={counts.ALL ? "/projects" : "/documents?upload=1"}>{counts.ALL ? "Show all projects" : "Upload a document"}</LinkButton>}><p>Enter a project title while uploading. Existing project records, documents and history are retained.</p></EmptyState> : <>
      <RecordCardList label="Projects and document counts">{projects.map(project => <RecordCard key={project.id} title={trash ? project.name : <Link href={`/projects/${project.id}`} className="underline-offset-4 hover:underline">{project.name}</Link>} subtitle={project.location ?? undefined} badges={<ProjectStatusBadge status={project.status} />} fields={[{ label: "Date created", value: formatDate(project.createdAt) }, { label: "Documents", value: project._count.documents }, { label: "Created by", value: project.createdBy.name }]} action={actions(project)} />)}</RecordCardList>
      <DataTable caption="Projects, creation date, available repository document count, creator, status and actions." head={<><Th>Project Title</Th><Th>Date Created</Th><Th align="right">Documents</Th><Th>Created By</Th><Th>Status</Th><Th align="right">Actions</Th></>}>
        {projects.map(project => <tr key={project.id} className="border-b last:border-b-0 hover:bg-muted/40"><RowTh className="max-w-sm">{trash ? project.name : <Link href={`/projects/${project.id}`} className="break-words font-medium underline-offset-4 hover:underline">{project.name}</Link>}</RowTh><Td>{formatDate(project.createdAt)}</Td><Td align="right" num>{project._count.documents}</Td><Td>{project.createdBy.name}</Td><Td><ProjectStatusBadge status={project.status} /></Td><Td align="right">{actions(project)}</Td></tr>)}
      </DataTable>
    </>}
    {!trash && canRetire && status === "ARCHIVED" && <p className="text-xs text-muted-foreground">Restoring a project preserves its documents and returns it to its previous status.</p>}
  </PageShell>;
}
