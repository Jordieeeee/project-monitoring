import { readQuery } from "@/lib/workspace";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkButton } from "@/components/link-button";
import { formatDate } from "@/lib/periods";
import { formatPeso } from "@/lib/money";
import { canArchiveProject, canRestoreProject } from "@/lib/project-lifecycle";
import { projectHref, projectSection } from "@/lib/workspace";
import { getProject } from "@/lib/server/projects/queries";
import { getProjectActivity } from "@/lib/server/projects/workspace";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { InternalProjectPanel } from "../_components/internal-project-panel";
import { WorkspaceNav } from "../_components/workspace-nav";
import { ProjectHistory } from "../_components/project-history";
import { ProjectStatusBadge } from "../_components/project-status-badge";
import { ArchiveProjectDialog } from "../_components/archive-project-dialog";
import { RestoreProjectDialog } from "../_components/restore-project-dialog";
import { DocumentRepository } from "../../documents/_components/document-repository";
export const metadata = { title: "Project workspace" };
type Query = { tab?: string; view?: string; page?: string; q?: string; fileType?: string; trash?: string; upload?: string; historyPage?: string; };
export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string; }>; searchParams: Promise<Query>; }) {
  const [{ id }, rawQuery] = await Promise.all([params, searchParams]);
  const query = readQuery(rawQuery);
  const project = await getProject(id);
  if(!project) notFound();
  const active = projectSection(query.tab);
  const subject = { role: project.user.role, status: project.status };
  const activity = active === "activity" ? await getProjectActivity(id, query.page) : null;
  return <PageShell>
    <PageHeader back={{ href: project.status === "ARCHIVED" ? "/projects?status=ARCHIVED" : "/projects", label: project.status === "ARCHIVED" ? "Project Archive" : "Projects" }}
      title={project.name} description={`${project.location ?? "Location not set"} · ${project.contractor ?? "Contractor not set"}`}
      actions={<>
        {project.user.role === "ADMIN" && project.canEditDetails && <LinkButton href={`/projects/${id}/edit`} variant="outline">Edit project</LinkButton>}
        {canArchiveProject(subject) && <ArchiveProjectDialog projectId={id} projectName={project.name} />}
        {canRestoreProject(subject) && <RestoreProjectDialog projectId={id} projectName={project.name} />}
      </>} />
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <ProjectStatusBadge status={project.status} />
      <span className="text-muted-foreground">Target {formatDate(project.targetCompletionDate)} · {project.responsible?.name || "Unassigned"}</span>
    </div>
    {project.status === "ARCHIVED" && <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">Archived record · project and document maintenance is locked. Documents and history remain available.</p>}
    <WorkspaceNav projectId={id} active={active} />
    {active === "overview" && <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Project information</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="eyebrow">Contract budget</dt>
              <dd className="num mt-2 font-medium">{project.budget === null ? "Not set" : formatPeso(project.budget)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Start date</dt>
              <dd className="mt-2">{formatDate(project.startDate)}</dd>{project.originalStartDate && <p className="mt-1 text-xs text-muted-foreground">Originally {formatDate(project.originalStartDate)}</p>}</div>
            <div>
              <dt className="eyebrow">Target completion</dt>
              <dd className="mt-2">{formatDate(project.targetCompletionDate)}</dd>{project.originalTargetCompletionDate && <p className="mt-1 text-xs text-muted-foreground">Originally {formatDate(project.originalTargetCompletionDate)}</p>}</div>
            <div>
              <dt className="eyebrow">Registered by</dt>
              <dd className="mt-2">{project.createdBy.name}</dd>
              <p className="mt-1 text-xs text-muted-foreground">{formatDate(project.createdAt)}</p>
            </div>
            {project.completedAt && <div>
              <dt className="eyebrow">Completed</dt>
              <dd className="mt-2">{formatDate(project.completedAt)}</dd>
            </div>}
          </dl>
        </CardContent>
      </Card>
      <Suspense fallback={<p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Loading milestones…</p>}>
        <InternalProjectPanel project={project} />
      </Suspense>
    </div>}
    {active === "documents" && <DocumentRepository projectId={id} projectStatus={project.status} query={query} />}
    {activity && <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Activity History</h2><LinkButton variant="outline" href={`/history/projects/${id}`}>Retained historical records</LinkButton></div>
      <p className="text-sm text-muted-foreground">Project and document changes, including retained historical events, with original attribution and revision details.</p>
      <div className="rounded-xl border bg-card p-5">
        <ProjectHistory entries={activity.entries} />
      </div>
      <nav aria-label="Activity pagination" className="flex flex-wrap gap-4 text-sm">
        <span>{activity.count} activities · Page {activity.page}</span>
        {activity.page > 1 && <LinkButton variant="outline" size="sm" href={`${projectHref(id, "activity")}&page=${activity.page - 1}`}>Previous</LinkButton>}
        {activity.page * 30 < activity.count && <LinkButton variant="outline" size="sm" href={`${projectHref(id, "activity")}&page=${activity.page + 1}`}>Next</LinkButton>}
      </nav>
    </section>}
  </PageShell>;
}
