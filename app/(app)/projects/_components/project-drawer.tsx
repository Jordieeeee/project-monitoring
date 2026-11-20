"use client";

import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { ArchiveRestore, Download, ExternalLink, Eye, FilePen, History, MoreHorizontal, RefreshCw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { FileDropZone } from "@/components/file-drop-zone";
import { FileIcon } from "@/components/file-icon";
import { FilePreviewDialog } from "@/components/file-preview-dialog";
import { FormAlert } from "@/components/form-alert";
import { AnchorButton, LinkButton } from "@/components/link-button";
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
import { ProjectStatusBadge } from "./project-status-badge";

/*
  PROJECT DETAILS DRAWER (2026-11-19).

  A right-hand drawer rather than a centred modal: it keeps the project list
  visible beside it (the reader's place is never lost), it has the height a
  file list needs, and it is the pattern Drive, Dropbox and OneDrive all use
  for "details of the selected thing". Full-width on phones.

  It is addressed by the URL (`/projects?project=<id>`), so a project can be
  linked, Back closes it, and the sidebar's recent projects open it. The
  drawer opens at once with a skeleton and fetches its contents through a
  Server Function, rather than waiting for a page navigation to finish.
  Opening and closing write the URL with the History API
  (`ProjectDrawerLink`, `closeProjectDrawer`), so the grid behind it is not
  re-rendered on the server just to change `?project=`.
*/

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

	return (
		<Drawer.Root open={Boolean(projectId)} onOpenChange={(open) => { if (!open) closeProjectDrawer(); }} swipeDirection="right">
			<Drawer.Portal>
				<Drawer.Backdrop className="fixed inset-0 z-50 bg-foreground/20 transition-opacity duration-(--duration-enter) data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit) data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-[1px]" />
				<Drawer.Viewport className="fixed inset-0 z-50 flex justify-end">
					<Drawer.Popup className="flex h-dvh w-full max-w-xl flex-col border-l bg-background text-foreground shadow-2xl outline-none [transform:translateX(var(--drawer-swipe-movement-x))] transition-transform duration-(--duration-enter) ease-(--ease-out) data-ending-style:translate-x-full data-ending-style:duration-(--duration-exit) data-starting-style:translate-x-full">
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
			<div className="flex items-start gap-3 border-b px-5 py-4 sm:px-6">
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
			<div className="flex items-center gap-3 border-b px-5 py-4 sm:px-6">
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
	const target = { projectId: project.id, projectName: project.name };
	const shown = filter.trim() ? files.filter((file) => `${file.title} ${file.filename}`.toLowerCase().includes(filter.trim().toLowerCase())) : files;

	function add(list: File[]) {
		const problems = uploads.upload(list, target);
		setRefused(problems);
		const accepted = list.length - problems.length;
		if (accepted > 0) notify({ title: `Uploading ${accepted} ${accepted === 1 ? "file" : "files"}`, description: `to ${project.name}. Progress is in the corner of the screen.` });
	}

	return (
		<>
			<header className="flex items-start gap-3 border-b px-5 py-4 sm:px-6">
				<div className="min-w-0 flex-1">
					<Drawer.Title className="text-lg leading-snug font-semibold tracking-tight break-words text-balance">{project.name}</Drawer.Title>
					<div className="mt-1.5 flex flex-wrap items-center gap-2">
						<ProjectStatusBadge status={project.status} />
						<span className="text-xs text-muted-foreground">{files.length} {files.length === 1 ? "file" : "files"} · {formatFileSize(project.totalBytes)}</span>
					</div>
				</div>
				<CloseButton />
			</header>

			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
				<section aria-label="Project summary" className="space-y-4 border-b px-5 py-5 sm:px-6">
					<Drawer.Description className={cn("text-sm leading-relaxed whitespace-pre-line text-pretty", !project.description && "text-muted-foreground italic")}>
						{project.description || "No description yet."}
					</Drawer.Description>
					<dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-muted/40 p-4">
						<Fact label="Created">{formatDate(project.createdAt)}</Fact>
						<Fact label="Last modified">{formatDateTime(project.lastUpdated)}</Fact>
						<Fact label="Total files"><span className="num">{files.length}</span></Fact>
						<Fact label="Created by">{project.createdByName}</Fact>
					</dl>
					<div className="flex flex-wrap gap-2">
						<LinkButton href={`/projects/${project.id}`} variant="ghost" size="sm">
							<ExternalLink aria-hidden="true" />Open full page
						</LinkButton>
					</div>
					{project.status === "ARCHIVED" && (
						<p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">This project is archived. Its files can be viewed and downloaded; restore it from its full page to change anything.</p>
					)}
				</section>

				<section aria-labelledby="drawer-files" className="space-y-3 px-5 py-5 sm:px-6">
					<div className="flex items-center justify-between gap-3">
						<h3 id="drawer-files" className="text-sm font-semibold">Files</h3>
						{files.length > 6 && (
							<Input type="search" aria-label="Filter files" placeholder="Filter files" value={filter} onChange={(event) => setFilter(event.target.value)} className="h-8 max-w-48 text-sm" />
						)}
					</div>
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
			</div>
		</>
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
				<Menu.Root>
					<Menu.Trigger render={<Button variant="ghost" size="icon" aria-label={`More actions for ${file.title}`} />}>
						<MoreHorizontal aria-hidden="true" />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner sideOffset={4} align="end" className="z-[60] outline-none">
							<Menu.Popup className="min-w-48 origin-(--transform-origin) rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none transition-[scale,opacity] duration-(--duration-fast) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
								{panel.canUpload && <Menu.Item className={itemClass} onClick={() => replaceInput.current?.click()}><RefreshCw aria-hidden="true" />Replace…</Menu.Item>}
								{panel.canManage && <Menu.Item className={itemClass} onClick={() => setRenaming(true)}><FilePen aria-hidden="true" />Rename…</Menu.Item>}
								<Menu.Item className={itemClass} render={<Link href={`/projects/${encodeURIComponent(panel.project.id)}/files/${encodeURIComponent(file.documentId)}`} />}><History aria-hidden="true" />Details &amp; versions</Menu.Item>
								{panel.canManage && <>
									<Menu.Separator className="my-1 h-px bg-border" />
									<Menu.Item className={cn(itemClass, "text-destructive [&_svg]:text-destructive")} onClick={() => setDeleting(true)}><Trash2 aria-hidden="true" />Delete…</Menu.Item>
								</>}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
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
					notify(problem ? { type: "error", title: "File not replaced", description: problem } : { title: "Replacing file", description: `${file.title} — the current version is kept in its history.` });
				}}
			/>
			<RenameDialog file={file} open={renaming} onOpenChange={setRenaming} onDone={onChanged} />
			<DeleteDialog file={file} open={deleting} onOpenChange={setDeleting} onDone={onChanged} />
			{canPreview && (
				<FilePreviewDialog
					file={{ title: file.title, mimeType: file.mimeType, href: versionHref(file), downloadHref: versionHref(file, true), meta }}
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
					<DialogDescription>It leaves the file list straight away. Administrators can restore it from “Recently deleted” at the bottom of this project’s files; its versions and history are kept.</DialogDescription>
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
	return (
		<details className="group rounded-lg border bg-muted/20">
			<summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 text-sm font-medium text-muted-foreground marker:content-none hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring">
				<Trash2 aria-hidden="true" className="size-4" />Recently deleted ({files.length})
			</summary>
			<ul className="divide-y border-t">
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
								<ArchiveRestore aria-hidden="true" />Restore
							</Button>
						)}
					</li>
				))}
			</ul>
		</details>
	);
}
