import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Archive, FolderOpen, Pencil } from "lucide-react";

import { LinkButton } from "@/components/link-button";
import { StatusPill } from "@/components/status-pill";
import { formatPeso } from "@/lib/money";
import { daysFromToday, formatDate } from "@/lib/periods";
import { canArchiveProject, canRestoreProject } from "@/lib/project-lifecycle";
import { getProject } from "@/lib/server/projects/queries";
import { getProjectActivity } from "@/lib/server/projects/workspace";
import { projectHref, projectSection, readQuery } from "@/lib/workspace";

import { MetaItem, PageHeader, PageShell } from "../../_components/page-shell";
import { ArchiveProjectDialog } from "../_components/archive-project-dialog";
import { DeleteProjectDialog } from "../_components/delete-project-dialog";
import { InternalProjectPanel } from "../_components/internal-project-panel";
import { ProjectHistory } from "../_components/project-history";
import { ProjectStatusBadge } from "../_components/project-status-badge";
import { RestoreProjectDialog } from "../_components/restore-project-dialog";
import { WorkspaceNav } from "../_components/workspace-nav";

export const metadata = { title: "Project" };

type Query = { tab?: string; view?: string; page?: string; q?: string; fileType?: string; category?: string; trash?: string; upload?: string; historyPage?: string };

function Fact({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
	return (
		<div className="min-w-0">
			<dt className="eyebrow">{label}</dt>
			<dd className="mt-1.5 text-sm font-medium break-words">{children}</dd>
			{note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
		</div>
	);
}

/*
  PROJECT WORKSPACE (2026-11-19).

  The header answers "which project, in what state, due when, owned by whom"
  with LABELLED facts — it used to read "Ongoing  Target 19 Mar 2027 · Maria
  Santos", leaving the reader to guess what the name was attached to. The one
  primary action is the thing people come here to do (add documents); editing,
  archiving and removal are outline/ghost and sit after it in that order of
  reversibility, with "Move to trash" — previously only on the list row — last.
*/
export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
	const [{ id }, rawQuery] = await Promise.all([params, searchParams]);
	const query = readQuery(rawQuery);
	const project = await getProject(id);
	if (!project) notFound();
	const active = projectSection(query.tab);
	const subject = { role: project.user.role, status: project.status };
	const activity = active === "activity" ? await getProjectActivity(id, query.page) : null;
	const archived = project.status === "ARCHIVED";
	const pastTarget = project.status === "ONGOING" && !!project.targetCompletionDate && daysFromToday(project.targetCompletionDate) < 0;
	const context = [project.location, project.contractor].filter(Boolean).join(" · ");

	return (
		<PageShell>
			<PageHeader
				breadcrumbs={[archived ? { href: "/projects?status=ARCHIVED", label: "Archived projects" } : { href: "/projects", label: "Projects" }]}
				title={project.name}
				description={project.description || context || undefined}
				meta={
					<>
						<ProjectStatusBadge status={project.status} />
						<MetaItem label="Target">
							<span className="inline-flex items-center gap-2">
								{formatDate(project.targetCompletionDate)}
								{pastTarget && <StatusPill tone="overdue">Past target</StatusPill>}
							</span>
						</MetaItem>
						<MetaItem label="Responsible">{project.responsible?.name ?? "Unassigned"}</MetaItem>
					</>
				}
				actions={
					<>
						{/* Files live in the project's panel on Projects, the one file view in the product. */}
						<LinkButton href={`/projects?project=${encodeURIComponent(id)}`}>
							<FolderOpen aria-hidden="true" />
							Files ({project._count.documents})
						</LinkButton>
						{project.user.role === "ADMIN" && project.canEditDetails && (
							<LinkButton href={`/projects/${id}/edit`} variant="outline">
								<Pencil aria-hidden="true" />
								Edit
							</LinkButton>
						)}
						{canArchiveProject(subject) && <ArchiveProjectDialog projectId={id} projectName={project.name} label="Archive" />}
						{canRestoreProject(subject) && <RestoreProjectDialog projectId={id} projectName={project.name} />}
						{project.user.role === "ADMIN" && <DeleteProjectDialog projectId={id} projectName={project.name} fromProjectPage />}
					</>
				}
			/>

			{archived && (
				<p className="flex items-start gap-2.5 rounded-lg border bg-muted/50 p-3 text-sm">
					<Archive aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
					<span>
						<span className="font-medium">This project is archived.</span>{" "}
						<span className="text-muted-foreground">Its files and history can be read and downloaded, but nothing can be uploaded or changed until it is restored.</span>
					</span>
				</p>
			)}

			<WorkspaceNav projectId={id} active={active} />

			{active === "overview" && (
				<div className="space-y-6">
					<section aria-labelledby="project-facts" className="rounded-xl border bg-card p-5">
						<h2 id="project-facts" className="sr-only">Project information</h2>
						<dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
							<Fact label="Contract budget">
								<span className="num">{project.budget === null ? "Not set" : formatPeso(project.budget)}</span>
							</Fact>
							<Fact label="Start date" note={project.originalStartDate ? `Originally ${formatDate(project.originalStartDate)}` : undefined}>
								{formatDate(project.startDate)}
							</Fact>
							<Fact label="Target completion" note={project.originalTargetCompletionDate ? `Originally ${formatDate(project.originalTargetCompletionDate)}` : undefined}>
								{formatDate(project.targetCompletionDate)}
							</Fact>
							{project.completedAt ? (
								<Fact label="Completed">{formatDate(project.completedAt)}</Fact>
							) : (
								<Fact label="Registered" note={`by ${project.createdBy.name}`}>{formatDate(project.createdAt)}</Fact>
							)}
						</dl>
					</section>
					<Suspense fallback={<p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Loading milestones…</p>}>
						<InternalProjectPanel project={project} />
					</Suspense>
				</div>
			)}

			{activity && (
				<section aria-labelledby="activity-heading" className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div>
							<h2 id="activity-heading" className="text-base font-semibold tracking-tight">Activity</h2>
							<p className="mt-0.5 text-sm text-muted-foreground">Every change to this project and its documents, newest first, with who made it.</p>
						</div>
						<LinkButton variant="ghost" size="sm" href={`/history/projects/${id}`}>Historical progress records</LinkButton>
					</div>
					<div className="rounded-xl border bg-card p-5">
						<ProjectHistory entries={activity.entries} />
					</div>
					<nav aria-label="Activity pages" className="flex flex-wrap items-center gap-3 text-sm">
						<span className="text-muted-foreground">
							{activity.count} {activity.count === 1 ? "entry" : "entries"} · Page {activity.page} of {Math.max(1, Math.ceil(activity.count / 30))}
						</span>
						{activity.page > 1 && <LinkButton variant="outline" size="sm" href={`${projectHref(id, "activity")}&page=${activity.page - 1}`}>Previous</LinkButton>}
						{activity.page * 30 < activity.count && <LinkButton variant="outline" size="sm" href={`${projectHref(id, "activity")}&page=${activity.page + 1}`}>Next</LinkButton>}
					</nav>
				</section>
			)}
		</PageShell>
	);
}
