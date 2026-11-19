import { CalendarDays, Clock3, FileStack, FolderClosed } from "lucide-react";
import Link from "next/link";

import { formatDate } from "@/lib/periods";
import type { ProjectCard as Card } from "@/lib/server/projects/queries";
import { cn } from "@/lib/utils";

import { ProjectStatusBadge } from "./project-status-badge";

/**
 * One project, as a card: title, description, created, files, last updated.
 * The whole card is one link that opens the details drawer (`?project=`), so
 * it is one tab stop, middle-click still opens it in a new tab, and Back
 * closes the drawer. Cards in a row share a height (`h-full` in a grid), and
 * the description is clamped to two lines so a long one never makes its row
 * uneven. Ongoing is the normal case and carries no pill.
 */
export function ProjectCard({ project, href }: { project: Card; href: string }) {
	return (
		<Link
			href={href}
			scroll={false}
			className={cn(
				"group flex h-full flex-col rounded-xl border bg-card p-5 transition-[border-color,box-shadow] duration-(--duration-fast)",
				"hover:border-primary/60 hover:shadow-md focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
			)}
		>
			<div className="flex items-start gap-3">
				<span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
					<FolderClosed className="size-5" />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="line-clamp-2 text-base leading-snug font-semibold tracking-tight break-words group-hover:text-primary">{project.name}</h2>
					{project.status !== "ONGOING" && <ProjectStatusBadge status={project.status} className="mt-1.5" />}
				</div>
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
		</Link>
	);
}
