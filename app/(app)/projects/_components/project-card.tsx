import { Archive, ArchiveRestore, CalendarDays, Clock3, FileStack, FolderClosed } from "lucide-react";

import { formatDate } from "@/lib/periods";
import type { ProjectCard as Card } from "@/lib/server/projects/queries";
import { cn } from "@/lib/utils";

import { ProjectDrawerLink } from "../../_components/project-drawer-link";

import { ArchiveProjectDialog } from "./archive-project-dialog";
import { DeleteProjectDialog } from "./delete-project-dialog";
import { ProjectStatusBadge } from "./project-status-badge";
import { RestoreProjectDialog } from "./restore-project-dialog";

/**
 * One project, as a card: title, description, created, files, last updated,
 * and — for a role that may change a project's lifecycle — one Archive or
 * Restore button; an archived card also carries Delete for `canDeleteProject`.
 *
 * The card opens the details drawer (`?project=`) through ONE link, the
 * title's, stretched over the whole card with `after:absolute after:inset-0`:
 * still one tab stop, middle-click still opens a new tab, Back still closes the
 * drawer. 🔴 The action sits in `relative z-10` because hit-testing follows
 * paint order — unlifted, the stretched link would sit on top of the button and
 * pressing "Archive" would open the project instead. Cards in a row share a
 * height (`h-full` in a grid), and the description is clamped to two lines so a
 * long one never makes its row uneven. Every card carries its status pill —
 * Ongoing included (2026-11-22, the user's call): with only Completed marked, an
 * unmarked card read as "status unknown" rather than "ongoing".
 */
export function ProjectCard({ project, href, action, canDelete = false }: { project: Card; href: string; action?: "archive" | "restore" | null; canDelete?: boolean }) {
	return (
		<div
			className={cn(
				"group relative flex h-full flex-col rounded-xl border bg-card p-5 transition-[border-color,box-shadow] duration-(--duration-fast)",
				"hover:border-primary/60 hover:shadow-md has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring",
			)}
		>
			<div className="flex items-start gap-3">
				<span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
					<FolderClosed className="size-5" />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="line-clamp-2 text-base leading-snug font-semibold tracking-tight break-words group-hover:text-primary">
						<ProjectDrawerLink projectId={project.id} href={href} className="outline-none after:absolute after:inset-0 after:rounded-xl">
							{project.name}
						</ProjectDrawerLink>
					</h2>
					<ProjectStatusBadge status={project.status} className="mt-1.5" />
				</div>
				{(action || canDelete) && (
					// Stacked, not side by side: a second button beside Restore would take
					// the title's width on a 19rem card. Delete sits under Restore.
					<div className="relative z-10 flex shrink-0 flex-col items-stretch gap-1.5">
						{action === "archive" && (
							<ArchiveProjectDialog projectId={project.id} projectName={project.name} label={<><Archive aria-hidden="true" />Archive<span className="sr-only"> {project.name}</span></>} variant="tinted" size="sm" />
						)}
						{action === "restore" && (
							<RestoreProjectDialog projectId={project.id} projectName={project.name} label={<><ArchiveRestore aria-hidden="true" />Restore<span className="sr-only"> {project.name}</span></>} variant="tinted" size="sm" />
						)}
						{canDelete && <DeleteProjectDialog projectId={project.id} projectName={project.name} files={project.files} />}
					</div>
				)}
			</div>
			<p className={cn("mt-3 line-clamp-2 min-h-10 text-sm leading-5 text-pretty", project.description ? "text-muted-foreground" : "text-muted-foreground/70 italic")}>
				{project.description || "No description"}
			</p>
			<dl className="mt-auto grid grid-cols-3 gap-2 border-t pt-4 text-xs">
				<div className="min-w-0">
					<dt className="flex items-center gap-1 text-muted-foreground"><FileStack aria-hidden="true" className="size-3.5" />Files</dt>
					<dd className="num mt-1 font-medium text-foreground">{project.files}</dd>
				</div>
				<div className="min-w-0">
					<dt className="flex items-center gap-1 text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3.5" />Created</dt>
					<dd className="num mt-1 truncate font-medium text-foreground">{formatDate(project.createdAt)}</dd>
				</div>
				<div className="min-w-0">
					<dt className="flex items-center gap-1 text-muted-foreground"><Clock3 aria-hidden="true" className="size-3.5" />Updated</dt>
					<dd className="num mt-1 truncate font-medium text-foreground">{formatDate(project.lastUpdated)}</dd>
				</div>
			</dl>
		</div>
	);
}
