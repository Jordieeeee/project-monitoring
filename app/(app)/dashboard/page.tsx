import { Activity, ArrowRight, CircleCheck, Clock3, Download, FileStack, FolderKanban, HardDrive, Plus } from "lucide-react";
import Link from "next/link";

import type { ComponentType, ReactNode } from "react";

import { FileIcon } from "@/components/file-icon";
import { AnchorButton, LinkButton } from "@/components/link-button";
import { formatFileSize } from "@/lib/attachments";
import { activityLabel } from "@/lib/constants";
import { formatDate, formatDateTime } from "@/lib/periods";
import { getCurrentUser } from "@/lib/auth";
import { projectHref } from "@/lib/workspace";
import { getExecutiveDashboard, type DashboardActivity } from "@/lib/server/dashboard/queries";

import { PageHeader, PageShell } from "../_components/page-shell";

export const metadata = { title: "Dashboard" };

/*
  EXECUTIVE SUMMARY (2026-11-19).

  Five figures, then three lists, in the order a reader scans: how much is
  here and where it stands (ongoing / completed), then what is new. Every card in a row is the same height (grid rows
  stretch and each card fills its cell), every panel has the same header
  height and padding, and every list has a stated empty state, so a quiet
  week looks deliberate rather than broken. All figures come from one SQL
  snapshot (`getExecutiveDashboard`).

  Milestone and target-date alerts are not on this screen any more; they are
  on each project's full page, where they can be acted on.
*/

function StatCard({ label, value, detail, href, Icon, className }: { label: string; value: string; detail: string; href: string; Icon: ComponentType<{ className?: string }>; className?: string }) {
	return (
		<Link
			href={href}
			className={`group flex h-full flex-col rounded-xl border bg-card p-5 transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-primary/60 hover:shadow-md focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring ${className ?? ""}`}
		>
			<span className="flex items-center justify-between gap-3">
				<span className="text-sm font-medium text-muted-foreground">{label}</span>
				<span aria-hidden="true" className="inline-flex size-9 items-center justify-center rounded-lg bg-secondary text-primary">
					<Icon className="size-4.5" />
				</span>
			</span>
			<span className="num mt-4 text-3xl font-semibold tracking-tight">{value}</span>
			<span className="mt-1 text-xs text-muted-foreground">{detail}</span>
		</Link>
	);
}

function Panel({ id, title, action, children, className }: { id: string; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
	return (
		<section aria-labelledby={id} className={`flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card ${className ?? ""}`}>
			<div className="flex min-h-14 items-center justify-between gap-3 border-b px-5 py-3">
				<h2 id={id} className="text-base font-semibold tracking-tight">{title}</h2>
				{action}
			</div>
			<div className="flex flex-1 flex-col">{children}</div>
		</section>
	);
}

function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
	return (
		<div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
			<p className="max-w-xs text-sm text-muted-foreground text-pretty">{children}</p>
			{action}
		</div>
	);
}

const drawer = (projectId: string) => `/projects?project=${encodeURIComponent(projectId)}`;

function activityHref(entry: DashboardActivity): string | null {
	if (entry.entityType === "Document" && entry.projectId) return projectHref(entry.projectId);
	if (entry.projectId) return drawer(entry.projectId);
	return null;
}

export default async function DashboardPage() {
	const [user, data] = await Promise.all([getCurrentUser(), getExecutiveDashboard()]);
	const firstName = user.name.split(/\s+/)[0] ?? user.name;
	const archivedProjects = data.totalProjects - data.ongoingProjects - data.completedProjects;

	return (
		<PageShell>
			<PageHeader
				title={`Welcome back, ${firstName}`}
				description="A summary of every project and file in the system."
				actions={
					<LinkButton href="/projects/new">
						<Plus aria-hidden="true" />New project
					</LinkButton>
				}
			/>

			<section aria-label="Summary" className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-5">
				<StatCard className="min-[420px]:col-span-2 xl:col-span-1" label="Total projects" value={data.totalProjects.toLocaleString("en-PH")} detail={`${archivedProjects.toLocaleString("en-PH")} archived`} href="/projects?filter=all" Icon={FolderKanban} />
				<StatCard label="Ongoing" value={data.ongoingProjects.toLocaleString("en-PH")} detail="Projects still in progress" href="/projects?filter=ONGOING" Icon={Activity} />
				<StatCard label="Completed" value={data.completedProjects.toLocaleString("en-PH")} detail="Projects marked as completed" href="/projects?filter=COMPLETED" Icon={CircleCheck} />
				<StatCard label="Total files" value={data.totalFiles.toLocaleString("en-PH")} detail="Current files across all projects" href="/projects" Icon={FileStack} />
				<StatCard label="Storage used" value={formatFileSize(data.storageBytes)} detail={`${data.storedVersions.toLocaleString("en-PH")} stored ${data.storedVersions === 1 ? "version" : "versions"}, including earlier ones`} href="/projects" Icon={HardDrive} />
			</section>

			<div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
				<Panel
					id="recent-projects"
					title="Recently created projects"
					action={<LinkButton variant="ghost" size="sm" href="/projects">View all<ArrowRight aria-hidden="true" /></LinkButton>}
				>
					{data.projects.length === 0 ? (
						<Empty action={<LinkButton size="sm" href="/projects/new"><Plus aria-hidden="true" />New project</LinkButton>}>No projects yet. Create one to start adding files.</Empty>
					) : (
						<ul className="divide-y">
							{data.projects.map((project) => (
								<li key={project.id}>
									<Link href={drawer(project.id)} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring">
										<span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary"><FolderKanban className="size-4.5" /></span>
										<span className="min-w-0 flex-1">
											<span className="block truncate text-sm font-medium">{project.name}</span>
											<span className="block truncate text-xs text-muted-foreground">{formatDate(project.createdAt)} · {project.createdByName}</span>
										</span>
										<span className="num shrink-0 text-xs text-muted-foreground">{project.files} {project.files === 1 ? "file" : "files"}</span>
									</Link>
								</li>
							))}
						</ul>
					)}
				</Panel>

				<Panel id="recent-activity" title="Recent activity">
					{data.activity.length === 0 ? (
						<Empty>Nothing has happened yet. Changes to projects, files and accounts appear here, newest first.</Empty>
					) : (
						<ol className="divide-y">
							{data.activity.map((entry) => {
								const href = activityHref(entry);
								const body = (
									<>
										<span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/70" />
										<span className="min-w-0 flex-1">
											<span className="block text-sm">
												<span className="font-medium">{entry.actorName}</span>{" "}
												<span className="text-muted-foreground">· {activityLabel(entry.action).toLowerCase()}</span>
											</span>
											{entry.subject && <span className="block truncate text-sm">{entry.subject}</span>}
											<span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><Clock3 aria-hidden="true" className="size-3" />{formatDateTime(entry.createdAt)}</span>
										</span>
									</>
								);
								return (
									<li key={entry.id}>
										{href ? (
											<Link href={href} className="flex items-start gap-3 px-5 py-3 transition-colors hover:bg-muted/40 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring">{body}</Link>
										) : (
											<div className="flex items-start gap-3 px-5 py-3">{body}</div>
										)}
									</li>
								);
							})}
						</ol>
					)}
				</Panel>

				<Panel id="latest-files" title="Latest uploaded files" className="lg:col-span-2 xl:col-span-1">
					{data.files.length === 0 ? (
						<Empty>No files yet. Files added to any project appear here.</Empty>
					) : (
						<ul className="divide-y">
							{data.files.map((file) => (
								<li key={file.versionId} className="relative flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40">
									<FileIcon mimeType={file.mimeType} size="sm" />
									<span className="min-w-0 flex-1">
										<Link href={projectHref(file.projectId)} className="block truncate text-sm font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-ring">
											{file.title}
										</Link>
										<span className="block truncate text-xs text-muted-foreground">
											{file.projectName} · {formatFileSize(file.fileSize)} · {formatDateTime(file.uploadedAt)}
										</span>
									</span>
									<AnchorButton
										href={`/documents/${encodeURIComponent(file.documentId)}/versions/${encodeURIComponent(file.versionId)}?download=1`}
										variant="ghost"
										size="icon"
										className="relative z-10 shrink-0"
										aria-label={`Download ${file.title}`}
										title="Download"
									>
										<Download aria-hidden="true" />
									</AnchorButton>
								</li>
							))}
						</ul>
					)}
				</Panel>
			</div>
		</PageShell>
	);
}
