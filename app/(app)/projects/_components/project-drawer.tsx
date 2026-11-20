"use client";

import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { Archive, ArchiveRestore, CheckCircle2, ChevronDown, CloudUpload, Download, Eye, FilePen, Lock, MoreHorizontal, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";

import { FileDropZone } from "@/components/file-drop-zone";
import { FileIcon } from "@/components/file-icon";
import { FilePreviewDialog } from "@/components/file-preview-dialog";
import { FormAlert } from "@/components/form-alert";
import { AnchorButton } from "@/components/link-button";
import { useNotify, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UPLOADS_CHANGED, useUploads } from "@/components/upload-tray";
import { formatFileSize } from "@/lib/attachments";
import { fileTypeLabel } from "@/lib/documents";
import { previewKindOf } from "@/lib/file-preview";
import { formatDate, formatDateTime } from "@/lib/periods";
import { manageDocument } from "@/lib/server/documents/actions";
import { loadProjectPanel } from "@/lib/server/projects/panel";
import type { ProjectFile, ProjectPanel } from "@/lib/server/projects/queries";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";
import { ACCEPTED_FILES } from "@/lib/upload-queue";
import { cn } from "@/lib/utils";

import { closeProjectDrawer } from "../../_components/project-drawer-link";
import { ArchiveProjectDialog } from "./archive-project-dialog";
import { ProjectActivity } from "./project-activity";
import { ProjectStatusBadge } from "./project-status-badge";
import { CompletionDialog, ProjectDescription } from "./project-summary-actions";
import { RestoreProjectDialog } from "./restore-project-dialog";

/*
  PROJECT DETAILS DRAWER (2026-11-19).

  A right-hand drawer rather than a centred modal: it keeps the project list
  visible beside it (the reader's place is never lost), it has the height a
  file list needs, and it is the pattern Drive, Dropbox and OneDrive all use
  for "details of the selected thing". Full-width on phones.

  Since 2026-11-20 it is the ONLY project view: the separate project page was
  merged into it (description editing, Mark as completed / Reopen, and the
  activity log with "See all activity"), and `/projects/<id>` redirects here.

  It is addressed by the URL (`/projects?project=<id>`), so a project can be
  linked, Back closes it, and the sidebar's recent projects open it. The
  drawer opens at once with a skeleton and fetches its contents through a
  Server Function, rather than waiting for a page navigation to finish.
  Opening and closing write the URL with the History API
  (`ProjectDrawerLink`, `closeProjectDrawer`), so the grid behind it is not
  re-rendered on the server just to change `?project=`.

  Refined 2026-11-20 (the user's call):
  - From `xl` up it is NON-MODAL: no backdrop, no focus trap, and pressing
    outside does not close it, so the grid stays sharp and clickable beside it
    and pressing another card swaps the drawer's project in place (the Linear /
    Jira side panel). Below `xl` it covers the screen and stays modal.
  - Project actions are visible buttons right of the title: Mark as completed /
    Reopen, Archive / Restore (a ⋯ menu was tried and dropped the same day —
    it hid them).
  - The drop zone sits above the files (it was briefly replaced by an Upload
    button, which hid where to drag — reverted the same day), and a file
    dropped ANYWHERE on the drawer is uploaded too, with a highlight while
    dragging.
*/

/*
  `xl` (1280px), not `lg`: at 1024px the 16rem sidebar plus the 36rem drawer
  left the grid ~150px wide — cards truncated to "20…" and a search box with no
  room to type (QA 2026-11-20). At 1280px the grid keeps one full 19rem column.
  Between `lg` and `xl` the drawer is the modal overlay it is on a tablet.
*/
const DESKTOP = "(min-width: 1280px)";
function subscribeDesktop(onChange: () => void) {
	const query = window.matchMedia(DESKTOP);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}
/** True from `xl` up, where the drawer sits beside a usable grid. Server render assumes a phone. */
function useDesktop() {
	return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP).matches, () => false);
}

const versionHref = (file: ProjectFile, download = false) =>
	`/documents/${encodeURIComponent(file.documentId)}/versions/${encodeURIComponent(file.versionId)}${download ? "?download=1" : ""}`;

export function ProjectDrawer() {
	const params = useSearchParams();
	const router = useRouter();
	const projectId = params.get("project");
	const [panel, setPanel] = useState<ProjectPanel | null | undefined>(undefined);
	const request = useRef(0);

	const reload = useCallback(async (id: string) => {
		const token = ++request.current;
		try {
			const next = await loadProjectPanel(id);
			if (token === request.current) setPanel(next);
		} catch {
			if (token === request.current) setPanel(null);
		}
	}, []);

	const [loadedFor, setLoadedFor] = useState<string | null>(null);
	if (projectId !== loadedFor) {
		setLoadedFor(projectId);
		setPanel(undefined);
	}
	useEffect(() => {
		if (projectId) void reload(projectId);
	}, [projectId, reload]);

	useEffect(() => {
		if (!projectId) return;
		const onChange = (event: Event) => {
			if ((event as CustomEvent<{ projectId: string }>).detail?.projectId === projectId) void reload(projectId);
		};
		window.addEventListener(UPLOADS_CHANGED, onChange);
		return () => window.removeEventListener(UPLOADS_CHANGED, onChange);
	}, [projectId, reload]);

	const changed = useCallback(() => {
		if (projectId) void reload(projectId);
		router.refresh();
	}, [projectId, reload, router]);
	const desktop = useDesktop();

	// Make room for the drawer on desktop so the grid reflows beside it (see globals.css).
	useEffect(() => {
		const root = document.documentElement;
		if (projectId) root.dataset.projectDrawer = "open";
		else delete root.dataset.projectDrawer;
		return () => { delete root.dataset.projectDrawer; };
	}, [projectId]);

	return (
		<Drawer.Root
			open={Boolean(projectId)}
			onOpenChange={(open) => { if (!open) closeProjectDrawer(); }}
			swipeDirection="right"
			modal={!desktop}
			disablePointerDismissal={desktop}
		>
			<Drawer.Portal>
				<Drawer.Backdrop className="fixed inset-0 z-50 bg-foreground/20 xl:hidden transition-opacity duration-(--duration-enter) data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit) data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-[1px]" />
				<Drawer.Viewport className="pointer-events-none fixed inset-0 z-50 flex justify-end">
					<Drawer.Popup className="pointer-events-auto relative flex h-dvh w-full max-w-xl flex-col border-l bg-background text-foreground shadow-2xl outline-none [transform:translateX(var(--drawer-swipe-movement-x))] transition-transform duration-(--duration-enter) ease-(--ease-out) data-ending-style:translate-x-full data-ending-style:duration-(--duration-exit) data-starting-style:translate-x-full">
						{panel === undefined ? <DrawerSkeleton /> : panel === null ? <Missing /> : <PanelBody panel={panel} onChanged={changed} />}
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

function CloseButton() {
	return (
		<Drawer.Close render={<Button variant="ghost" size="icon" className="shrink-0" />} aria-label="Close project details">
			<X aria-hidden="true" />
		</Drawer.Close>
	);
}

function DrawerSkeleton() {
	return (
		<div className="flex flex-1 flex-col" role="status" aria-label="Loading project">
			<div className="flex min-h-(--app-header-height) shrink-0 items-center gap-3 border-b px-5 py-3 sm:px-6">
				<div className="flex-1 space-y-2">
					<div className="h-6 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
					<div className="h-4 w-1/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
				</div>
				<Drawer.Title className="sr-only">Loading project</Drawer.Title>
				<CloseButton />
			</div>
			<div className="space-y-3 p-5 sm:p-6">
				{[0, 1, 2, 3].map((row) => <div key={row} className="h-14 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />)}
			</div>
		</div>
	);
}

function Missing() {
	return (
		<div className="flex flex-1 flex-col">
			<div className="flex min-h-(--app-header-height) shrink-0 items-center gap-3 border-b px-5 py-3 sm:px-6">
				<Drawer.Title className="flex-1 text-lg font-semibold">Project not found</Drawer.Title>
				<CloseButton />
			</div>
			<p className="p-6 text-sm text-muted-foreground">This project may have been moved to trash, or the link is out of date.</p>
		</div>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="min-w-0">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="mt-0.5 truncate text-sm font-medium">{children}</dd>
		</div>
	);
}

function PanelBody({ panel, onChanged }: { panel: ProjectPanel; onChanged: () => void }) {
	const { project, files, deleted } = panel;
	const uploads = useUploads();
	const notify = useNotify();
	const [filter, setFilter] = useState("");
	const [refused, setRefused] = useState<string[]>([]);
	const [dragging, setDragging] = useState(false);
	const dragDepth = useRef(0);
	const target = { projectId: project.id, projectName: project.name };
	const shown = filter.trim() ? files.filter((file) => `${file.title} ${file.filename}`.toLowerCase().includes(filter.trim().toLowerCase())) : files;

	function add(list: File[]) {
		if (!list.length) return;
		const problems = uploads.upload(list, target);
		setRefused(problems);
		const accepted = list.length - problems.length;
		if (accepted > 0) notify({ title: `Uploading ${accepted} ${accepted === 1 ? "file" : "files"}`, description: `to ${project.name}. Progress is in the corner of the screen.` });
	}

	// Drop anywhere on the drawer. Only a drag carrying FILES lights it up, so
	// dragging text or a link across it does nothing.
	const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
	const dropHandlers = panel.canUpload ? {
		onDragEnter: (event: DragEvent) => { if (!carriesFiles(event)) return; event.preventDefault(); dragDepth.current += 1; setDragging(true); },
		onDragOver: (event: DragEvent) => { if (carriesFiles(event)) event.preventDefault(); },
		onDragLeave: (event: DragEvent) => { if (!carriesFiles(event)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragging(false); },
		onDrop: (event: DragEvent) => {
			if (!carriesFiles(event)) return;
			dragDepth.current = 0;
			setDragging(false);
			// Dropped on the drop zone itself: it has already taken the files.
			if (event.defaultPrevented) return;
			event.preventDefault();
			add(Array.from(event.dataTransfer.files));
		},
	} : {};

	return (
		<div className="relative flex min-h-0 flex-1 flex-col" {...dropHandlers}>
			{/* Title left, actions right, Close last (from `sm`). Below `sm` the drawer is
			    phone-width, so the actions drop to their own row under the title rather
			    than squeezing it to a word per line. At least --app-header-height tall,
			    so beside the non-modal drawer (xl) its rule continues the app header's. */}
			<header className="grid min-h-(--app-header-height) shrink-0 grid-cols-[minmax(0,1fr)_auto] content-center items-start gap-x-2 gap-y-3 border-b px-5 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:px-6">
				<div className="col-start-1 row-start-1 min-w-0">
					<Drawer.Title className="text-lg leading-snug font-semibold tracking-tight break-words text-balance">{project.name}</Drawer.Title>
					<div className="mt-1.5 flex flex-wrap items-center gap-2">
						<ProjectStatusBadge status={project.status} />
						<span className="text-xs text-muted-foreground">{files.length} {files.length === 1 ? "file" : "files"} · {formatFileSize(project.totalBytes)}</span>
					</div>
				</div>
				<ProjectActions panel={panel} onChanged={onChanged} />
				<div className="col-start-2 row-start-1 sm:col-start-3">
					<CloseButton />
				</div>
			</header>

			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
				<section aria-label="Project summary" className="space-y-4 border-b px-5 py-5 sm:px-6">
					<ProjectDescription projectId={project.id} description={project.description} editable={panel.canEdit} onSaved={onChanged}>
						<Drawer.Description className={cn("text-sm leading-relaxed whitespace-pre-line text-pretty", !project.description && "text-muted-foreground italic")}>
							{project.description || "No description yet."}
						</Drawer.Description>
					</ProjectDescription>
					<dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-muted/40 p-4">
						<Fact label="Created">
							{formatDate(project.createdAt)}
							<span className="block truncate text-xs font-normal text-muted-foreground">by {project.createdByName}</span>
						</Fact>
						<Fact label="Last modified">{formatDateTime(project.lastUpdated)}</Fact>
						{project.completedAt && <Fact label="Completed">{formatDate(project.completedAt)}</Fact>}
					</dl>
					{project.status === "ARCHIVED" && (
						<p className="flex items-start gap-2 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
							<Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
							<span>This project is archived and read-only. Its files can be viewed and downloaded; {panel.canRestore ? "restore it with the Restore button at the top" : "an administrator can restore it"} to change anything.</span>
						</p>
					)}
					{project.status === "COMPLETED" && (
						<p className="flex items-start gap-2 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
							<Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
							<span>This project is completed and read-only. Its files can be viewed and downloaded; {panel.canChangeCompletion ? "reopen it with Reopen project at the top" : "an administrator can reopen it"} to change anything.</span>
						</p>
					)}
				</section>

				<section aria-labelledby="drawer-files" className="space-y-3 px-5 py-5 sm:px-6">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h3 id="drawer-files" className="text-sm font-semibold">Files</h3>
						{files.length > 6 && (
							<Input type="search" aria-label="Filter files" placeholder="Filter files" value={filter} onChange={(event) => setFilter(event.target.value)} className="h-8 w-40 text-sm" />
						)}
					</div>
					{/* The visible drop zone stays (the user's call, 2026-11-20): an Upload button
					    alone hid where to drag. Files dropped anywhere else on the drawer still upload. */}
					{panel.canUpload && <FileDropZone onFiles={add} compact />}
					{refused.length > 0 && <FormAlert>{`Not added: ${refused.join(" ")}`}</FormAlert>}
					{files.length === 0 ? (
						<p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No files yet.{panel.canUpload ? " Drag files above, or browse, to add the first." : ""}</p>
					) : shown.length === 0 ? (
						<p className="p-4 text-center text-sm text-muted-foreground">No files match “{filter}”.</p>
					) : (
						<ul aria-label="Files" className="divide-y rounded-lg border bg-card">
							{shown.map((file) => (
								<FileRow key={file.documentId} file={file} panel={panel} onChanged={onChanged} />
							))}
						</ul>
					)}
					{deleted.length > 0 && <DeletedFiles files={deleted} canRestore={panel.canManage} onChanged={onChanged} />}
				</section>

				<ProjectActivity projectId={project.id} projectName={project.name} latest={panel.activity.entries} total={panel.activity.total} historicalReports={panel.historicalReports} />
			</div>

			{dragging && (
				<div aria-hidden="true" className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/90 text-center">
					<CloudUpload className="size-8 text-primary" />
					<p className="text-sm font-semibold">Drop to upload</p>
					<p className="max-w-xs text-xs text-muted-foreground">to {project.name}</p>
				</div>
			)}
		</div>
	);
}

/**
 * The project's own actions as visible buttons to the right of its title (the
 * user's call, 2026-11-20: a ⋯ menu hid them; under the title only on phones). Each opens its confirmation; nothing
 * here acts on a single press. Renders nothing when the reader can do none of
 * them. Archive is outline, not red: archiving deletes nothing (the red is on
 * the confirm button inside its dialog).
 */
function ProjectActions({ panel, onChanged }: { panel: ProjectPanel; onChanged: () => void }) {
	const { project } = panel;
	const [completionOpen, setCompletionOpen] = useState(false);
	const [archiveOpen, setArchiveOpen] = useState(false);
	const [restoreOpen, setRestoreOpen] = useState(false);
	const canComplete = panel.canChangeCompletion;
	if (!canComplete && !panel.canArchive && !panel.canRestore) return null;
	const completed = project.status === "COMPLETED";

	return (
		<div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:flex-nowrap sm:justify-end">
			{canComplete && (
				<Button type="button" variant="outline" size="sm" onClick={() => setCompletionOpen(true)}>
					{completed ? <RotateCcw aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
					{completed ? "Reopen project" : "Mark as completed"}
				</Button>
			)}
			{panel.canArchive && (
				<Button type="button" variant="outline" size="sm" onClick={() => setArchiveOpen(true)}>
					<Archive aria-hidden="true" />Archive
				</Button>
			)}
			{panel.canRestore && (
				<Button type="button" variant="outline" size="sm" onClick={() => setRestoreOpen(true)}>
					<ArchiveRestore aria-hidden="true" />Restore
				</Button>
			)}
			{/* Keyed by status so each change starts a fresh form. */}
			{canComplete && (
				<CompletionDialog key={`complete-${project.status}`} projectId={project.id} projectName={project.name} completed={completed} open={completionOpen} onOpenChange={setCompletionOpen} onDone={onChanged} />
			)}
			{panel.canArchive && (
				<ArchiveProjectDialog key={`archive-${project.status}`} projectId={project.id} projectName={project.name} open={archiveOpen} onOpenChange={setArchiveOpen} onDone={onChanged} />
			)}
			{panel.canRestore && (
				<RestoreProjectDialog key={`restore-${project.status}`} projectId={project.id} projectName={project.name} open={restoreOpen} onOpenChange={setRestoreOpen} onDone={onChanged} />
			)}
		</div>
	);
}

const nameClass = "block truncate text-sm font-medium underline-offset-4 hover:text-primary hover:underline focus-visible:outline-3 focus-visible:outline-ring";
const itemClass = "flex min-h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 text-sm outline-none select-none data-highlighted:bg-muted data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground";

function FileRow({ file, panel, onChanged }: { file: ProjectFile; panel: ProjectPanel; onChanged: () => void }) {
	const uploads = useUploads();
	const notify = useNotify();
	const replaceInput = useRef<HTMLInputElement>(null);
	const [renaming, setRenaming] = useState(false);
	const [deleting, setDeleting] = useState(false);
	const [previewing, setPreviewing] = useState(false);
	// Every accepted type has a viewer now; a type without one still downloads.
	const canPreview = previewKindOf(file.mimeType) !== null;
	const meta = `${fileTypeLabel(file.mimeType)} · ${formatFileSize(file.fileSize)} · ${formatDate(file.uploadedAt)} · ${file.uploadedByName}`;

	return (
		// The whole row opens the viewer: the name's button is stretched over it
		// (after:inset-0), and the action buttons are lifted above that overlay
		// (relative z-10) so they still get their own clicks. One tab stop, no row
		// click handler — the same pattern as the project registry.
		<li className="group relative flex items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/40 sm:px-4">
			<FileIcon mimeType={file.mimeType} />
			<div className="min-w-0 flex-1">
				{canPreview ? (
					<button type="button" onClick={() => setPreviewing(true)} className={cn(nameClass, "max-w-full cursor-pointer text-left after:absolute after:inset-0")} title={file.title}>
						{file.title}
					</button>
				) : (
					<a href={versionHref(file, true)} className={cn(nameClass, "after:absolute after:inset-0")} title={file.title}>
						{file.title}
					</a>
				)}
				<p className="truncate text-xs text-muted-foreground">
					{fileTypeLabel(file.mimeType)} · {formatFileSize(file.fileSize)} · {formatDate(file.uploadedAt)}
					<span className="hidden sm:inline"> · {file.uploadedByName}</span>
					{file.versionNo > 1 && <> · v{file.versionNo}</>}
				</p>
			</div>
			<div className="relative z-10 flex shrink-0 items-center">
				{canPreview && (
					<Button type="button" onClick={() => setPreviewing(true)} variant="ghost" size="icon" aria-label={`View ${file.title}`} title="View">
						<Eye aria-hidden="true" />
					</Button>
				)}
				<AnchorButton href={versionHref(file, true)} variant="ghost" size="icon" aria-label={`Download ${file.title}`} title="Download">
					<Download aria-hidden="true" />
				</AnchorButton>
				{(panel.canUpload || panel.canManage) && <Menu.Root>
					<Menu.Trigger render={<Button variant="ghost" size="icon" aria-label={`More actions for ${file.title}`} />}>
						<MoreHorizontal aria-hidden="true" />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner sideOffset={4} align="end" className="z-[60] outline-none">
							<Menu.Popup className="min-w-48 origin-(--transform-origin) rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none transition-[scale,opacity] duration-(--duration-fast) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
								{panel.canUpload && <Menu.Item className={itemClass} onClick={() => replaceInput.current?.click()}><RefreshCw aria-hidden="true" />Replace…</Menu.Item>}
								{panel.canManage && <Menu.Item className={itemClass} onClick={() => setRenaming(true)}><FilePen aria-hidden="true" />Rename…</Menu.Item>}
								{panel.canManage && <>
									<Menu.Separator className="my-1 h-px bg-border" />
									<Menu.Item className={cn(itemClass, "text-destructive [&_svg]:text-destructive")} onClick={() => setDeleting(true)}><Trash2 aria-hidden="true" />Delete…</Menu.Item>
								</>}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>}
			</div>
			<input
				ref={replaceInput}
				type="file"
				accept={ACCEPTED_FILES}
				className="sr-only"
				tabIndex={-1}
				aria-hidden="true"
				onChange={(event) => {
					const picked = event.target.files?.[0];
					event.target.value = "";
					if (!picked) return;
					const problem = uploads.replace(picked, { projectId: panel.project.id, projectName: panel.project.name, documentId: file.documentId, expectedVersion: file.versionNo });
					notify(problem ? { type: "error", title: "File not replaced", description: problem } : { title: "Replacing file", description: `${file.title} — the previous version is kept on record.` });
				}}
			/>
			<RenameDialog file={file} open={renaming} onOpenChange={setRenaming} onDone={onChanged} />
			<DeleteDialog file={file} open={deleting} onOpenChange={setDeleting} onDone={onChanged} />
			{canPreview && (
				<FilePreviewDialog
					file={{ title: file.title, mimeType: file.mimeType, href: versionHref(file), downloadHref: versionHref(file, true), meta, description: file.description, descriptionState: file.descriptionState }}
					open={previewing}
					onOpenChange={setPreviewing}
				/>
			)}
		</li>
	);
}

async function manage(documentId: string, fields: Record<string, string>) {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	try {
		return await manageDocument(documentId, EMPTY_ACTION_STATE, data);
	} catch {
		return { ok: false, formError: "Could not reach the server. Check the connection and try again." };
	}
}

function RenameDialog({ file, open, onOpenChange, onDone }: { file: ProjectFile; open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void }) {
	const notify = useNotify();
	const [title, setTitle] = useState(file.title);
	const [error, setError] = useState("");
	const [pending, setPending] = useState(false);
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) { setTitle(file.title); setError(""); }
	}
	async function save(event: React.FormEvent) {
		event.preventDefault();
		const next = title.trim();
		if (!next) { setError("Enter a name."); return; }
		if (next === file.title) { onOpenChange(false); return; }
		setPending(true);
		const result = await manage(file.documentId, { intent: "edit", title: next });
		setPending(false);
		if (!result.ok) { setError(result.formError ?? "The file could not be renamed."); return; }
		onOpenChange(false);
		notify({ title: "File renamed", description: next });
		onDone();
	}
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Rename file</DialogTitle>
					<DialogDescription>The name shown in this project. The stored file “{file.filename}” is unchanged.</DialogDescription>
				</DialogHeader>
				<form onSubmit={save} className="space-y-4" noValidate>
					{error && <FormAlert>{error}</FormAlert>}
					<label className="block space-y-2 text-sm">
						<span className="font-medium">Name</span>
						<Input autoFocus required maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} onFocus={(event) => event.currentTarget.select()} />
					</label>
					<DialogFooter>
						<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
						<Button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Rename"}</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function DeleteDialog({ file, open, onOpenChange, onDone }: { file: ProjectFile; open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void }) {
	const toasts = useToasts();
	const [error, setError] = useState("");
	const [pending, setPending] = useState(false);
	async function confirm() {
		setPending(true);
		const result = await manage(file.documentId, { intent: "delete" });
		setPending(false);
		if (!result.ok) { setError(result.formError ?? "The file could not be deleted."); return; }
		onOpenChange(false);
		onDone();
		const toastId = toasts.add({
			title: "File deleted",
			description: file.title,
			timeout: 8000,
			actionProps: {
				children: "Undo",
				onClick: async () => {
					// Replace this toast rather than adding a second one: a "File deleted"
					// toast left on screen with a live Undo after the file is back offers an
					// action that can only fail.
					toasts.update(toastId, { title: "Restoring…", actionProps: undefined, timeout: 0 });
					const undo = await manage(file.documentId, { intent: "restore" });
					toasts.update(toastId, undo.ok
						? { title: "File restored", description: file.title, timeout: 5000 }
						: { type: "error", title: "Could not restore", description: undo.formError, timeout: 5000 });
					onDone();
				},
			},
		});
	}
	return (
		<Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (next) setError(""); }}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete “{file.title}”?</DialogTitle>
					<DialogDescription>It leaves the file list straight away. Administrators can restore it from “Recently deleted” at the bottom of this project’s files; its earlier versions are kept on record.</DialogDescription>
				</DialogHeader>
				{error && <FormAlert>{error}</FormAlert>}
				<DialogFooter>
					<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Keep file</DialogClose>
					<Button type="button" variant="destructive" disabled={pending} aria-busy={pending} onClick={confirm}>{pending ? "Deleting…" : "Delete file"}</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function DeletedFiles({ files, canRestore, onChanged }: { files: ProjectFile[]; canRestore: boolean; onChanged: () => void }) {
	const notify = useNotify();
	const [busy, setBusy] = useState<string | null>(null);
	const [open, setOpen] = useState(false);
	const listId = useId();
	return (
		// A button, not <details>: the drawer's swipe handling cancels the native
		// toggle of a <summary> (pressing it did nothing, 2026-11-20).
		<div className="rounded-lg border bg-muted/20">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={listId}
				onClick={() => setOpen((value) => !value)}
				className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-4 text-left text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring"
			>
				<Trash2 aria-hidden="true" className="size-4" />
				<span className="flex-1">Recently deleted ({files.length})</span>
				<ChevronDown aria-hidden="true" className={cn("size-4 transition-transform duration-(--duration-fast)", open && "rotate-180")} />
			</button>
			{open && (
				<ul id={listId} className="divide-y border-t">
					{files.map((file) => (
						<li key={file.documentId} className="flex items-center gap-3 px-4 py-2.5">
							<FileIcon mimeType={file.mimeType} size="sm" className="opacity-70" />
							<span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{file.title}</span>
							{canRestore && (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={busy === file.documentId}
									onClick={async () => {
										setBusy(file.documentId);
										const result = await manage(file.documentId, { intent: "restore" });
										setBusy(null);
										notify(result.ok ? { title: "File restored", description: file.title } : { type: "error", title: "Could not restore", description: result.formError });
										onChanged();
									}}
								>
									<ArchiveRestore aria-hidden="true" />Restore<span className="sr-only"> {file.title}</span>
								</Button>
							)}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
