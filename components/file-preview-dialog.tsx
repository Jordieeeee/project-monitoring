"use client";

import { Download, ExternalLink } from "lucide-react";
import { useRef, useState } from "react";

import { AnchorButton } from "@/components/link-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { browserRenders, previewKindOf } from "@/lib/file-preview";
import { cn } from "@/lib/utils";

import { ArchiveView, SlidesView, WordView, WorkbookView } from "./file-preview-views";

/*
  Views any stored file over the page instead of in a new tab, so the reader
  keeps their place (the project drawer). The bytes still come from the
  authorized version route (`/documents/<id>/versions/<versionId>`), which
  sends PDFs and images `inline` with `frame-ancestors 'self'`; Word, Excel,
  PowerPoint and ZIP are fetched with `?preview=1` and read in the browser by
  file-preview-views.tsx. Either way the route checks access and logs
  DOCUMENT_PREVIEWED.

  Only mounted while open: closing the dialog unmounts the <img>/<iframe>, so
  a file is fetched when somebody asks to see it, never on page load.

  "Open in new tab" stays in the footer on purpose — a phone's in-frame PDF
  viewer often shows only the first page, and the full browser viewer is the
  escape for that.
*/

export type PreviewableFile = {
	title: string;
	mimeType: string;
	/** Inline URL (no `?download=1`). */
	href: string;
	/** Download URL. */
	downloadHref: string;
	/** One line under the title: type · size · date. */
	meta?: string;
	/** What the file is, if known (2026-11-20: the file page that showed it was removed). */
	description?: string | null;
	/** GENERATED, MANUAL, PENDING, PROCESSING or UNAVAILABLE — how the description came to be. */
	descriptionState?: string;
};

export function FilePreviewDialog({ file, open, onOpenChange }: { file: PreviewableFile; open: boolean; onOpenChange: (open: boolean) => void }) {
	const kind = previewKindOf(file.mimeType);
	/*
	  Focus starts on Close, never in the preview. Left to the default, the first
	  tab stop is the preview frame (the browser's PDF viewer, the Word iframe),
	  and a key pressed inside a frame never reaches this dialog — so Escape did
	  nothing (QA 2026-11-20). Tab still moves into the preview.
	*/
	const closeRef = useRef<HTMLButtonElement>(null);
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent initialFocus={closeRef} className="grid h-[min(92dvh,56rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 sm:max-w-5xl">
				<DialogHeader className="min-w-0 gap-1 pr-2">
					<DialogTitle className="truncate" title={file.title}>{file.title}</DialogTitle>
					{file.meta && <DialogDescription className="truncate">{file.meta}</DialogDescription>}
					<FileAbout description={file.description} state={file.descriptionState} />
				</DialogHeader>
				{open && <PreviewBody key={file.href} file={file} />}
				<DialogFooter className="sm:justify-between">
					{kind && browserRenders(kind) ? (
						<AnchorButton href={file.href} target="_blank" rel="noopener" variant="ghost">
							<ExternalLink aria-hidden="true" />
							Open in new tab
						</AnchorButton>
					) : <span />}
					<div className="flex flex-col-reverse gap-2 sm:flex-row">
						<DialogClose ref={closeRef} render={<Button variant="outline" />}>Close</DialogClose>
						<AnchorButton href={file.downloadHref} variant="default">
							<Download aria-hidden="true" />
							Download
						</AnchorButton>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function PreviewBody({ file }: { file: PreviewableFile }) {
	const kind = previewKindOf(file.mimeType);
	if (kind === "pdf" || kind === "image") return <BrowserView file={file} isImage={kind === "image"} />;
	return (
		<div className="relative min-h-0 overflow-hidden rounded-lg border bg-muted/50">
			{kind === "word" && <WordView href={file.href} />}
			{kind === "excel" && <WorkbookView href={file.href} />}
			{kind === "powerpoint" && <SlidesView href={file.href} />}
			{kind === "zip" && <ArchiveView href={file.href} />}
			{kind === null && (
				<p className="grid size-full place-items-center p-6 text-center text-sm text-muted-foreground">This type of file cannot be previewed. Download it to open it.</p>
			)}
		</div>
	);
}

/** PDF and images: the browser draws them itself, straight from the route. */
function BrowserView({ file, isImage }: { file: PreviewableFile; isImage: boolean }) {
	const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

	return (
		<div className="relative min-h-0 overflow-hidden rounded-lg border bg-muted/50">
			{state !== "ready" && (
				<div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground" role={state === "failed" ? "alert" : "status"}>
					{state === "loading" ? "Loading preview…" : "This file could not be shown. Try downloading it instead; if that also fails, contact the administrator."}
				</div>
			)}
			{isImage ? (
				// eslint-disable-next-line @next/next/no-img-element -- an authorized, uncached file route; next/image would proxy and cache it.
				<img
					src={file.href}
					alt={file.title}
					className="size-full object-contain transition-opacity duration-(--duration-enter) data-[state=loading]:opacity-0 data-[state=failed]:hidden"
					data-state={state}
					onLoad={() => setState("ready")}
					onError={() => setState("failed")}
				/>
			) : (
				<iframe
					src={file.href}
					title={`Preview of ${file.title}`}
					className="size-full bg-background transition-opacity duration-(--duration-enter) data-[state=loading]:opacity-0"
					data-state={state}
					onLoad={() => setState("ready")}
				/>
			)}
		</div>
	);
}

/**
 * The file's description under its title. Long ones are clamped to three
 * lines with a "Show more" toggle so the file itself keeps the space. An
 * automatic description says so — it was read from the file's text by a
 * machine and can be wrong. Nothing is shown when there is no description.
 */
function FileAbout({ description, state }: { description?: string | null; state?: string }) {
	const [expanded, setExpanded] = useState(false);
	const waiting = state === "PENDING" || state === "PROCESSING";
	const text = description?.trim();
	if (!text) {
		return waiting ? <p role="status" className="text-xs text-muted-foreground">A description is being prepared from the file’s text.</p> : null;
	}
	const long = text.length > 220 || text.split("\n").length > 3;
	return (
		<div className="mt-1 max-w-prose rounded-lg bg-muted/40 px-3 py-2">
			<p className={cn("text-sm leading-relaxed whitespace-pre-line text-pretty break-words", !expanded && long && "line-clamp-3")}>{text}</p>
			<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
				{state === "GENERATED" && <p className="text-xs text-muted-foreground">Written automatically from the file’s text — check it against the file.</p>}
				{long && (
					<button
						type="button"
						onClick={() => setExpanded((value) => !value)}
						aria-expanded={expanded}
						className="text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-3 focus-visible:outline-ring"
					>
						{expanded ? "Show less" : "Show more"}
					</button>
				)}
			</div>
		</div>
	);
}
