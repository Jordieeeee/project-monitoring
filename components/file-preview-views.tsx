"use client";

import { File, Folder } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatFileSize } from "@/lib/attachments";
import { columnLabel } from "@/lib/file-preview";
import { formatDate } from "@/lib/periods";
import { cn } from "@/lib/utils";

import type { ArchiveEntry, Sheet, Slide } from "./file-preview-readers";

/*
  The viewers for files a browser cannot draw by itself. Each one fetches the
  bytes from the authorized version route with `?preview=1` (so the access is
  audited as a view, not a download) and reads them in the browser.

  🔴 Nothing from inside a file is ever inserted into this page as HTML.
  Excel, PowerPoint and ZIP contents come back from the readers as plain
  strings and are rendered by React as text. Word is the one format rendered
  to markup (by docx-preview), and that markup goes into an
  `<iframe sandbox="allow-same-origin">` — no `allow-scripts`, so nothing in
  it can run, and its styles cannot leak into the app.
*/

type Status = { state: "loading" } | { state: "failed"; message: string };

const FAILED = "This file could not be shown. Try downloading it instead; if that also fails, contact the administrator.";

function previewUrl(href: string) {
	return `${href}${href.includes("?") ? "&" : "?"}preview=1`;
}

/** Fetches the file and runs `read` over it; re-runs only when the file changes. */
function useReadFile<T>(href: string, read: (bytes: ArrayBuffer) => Promise<T>): T | Status {
	const [result, setResult] = useState<T | Status>({ state: "loading" });
	const reader = useRef(read);
	useEffect(() => {
		let live = true;
		(async () => {
			try {
				const response = await fetch(previewUrl(href), { credentials: "same-origin", cache: "no-store" });
				if (!response.ok) throw new Error((await response.text()) || FAILED);
				const value = await reader.current(await response.arrayBuffer());
				if (live) setResult(value);
			} catch (error) {
				if (live) setResult({ state: "failed", message: error instanceof Error && error.message ? error.message : FAILED });
			}
		})();
		return () => {
			live = false;
		};
	}, [href]);
	return result;
}

const isStatus = (value: unknown): value is Status =>
	typeof value === "object" && value !== null && "state" in value && ((value as Status).state === "loading" || (value as Status).state === "failed");

export function StatusPanel({ status }: { status: Status }) {
	return (
		<div className="grid size-full place-items-center p-6 text-center text-sm text-muted-foreground" role={status.state === "failed" ? "alert" : "status"}>
			{status.state === "loading" ? "Loading preview…" : status.message}
		</div>
	);
}

function Note({ children }: { children: ReactNode }) {
	return <p className="border-t bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{children}</p>;
}

// ── Word ────────────────────────────────────────────────────────────────────

const FRAME_DOC = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
html,body{margin:0;background:#e5e7eb}
.docx-wrapper{background:#e5e7eb!important;padding:16px!important}
.docx-wrapper>section.docx{box-shadow:0 1px 3px rgb(0 0 0/.15)!important;margin-bottom:16px!important}
</style></head><body></body></html>`;

export function WordView({ href }: { href: string }) {
	const bytes = useReadFile(href, async (buffer) => ({ buffer }));
	const frame = useRef<HTMLIFrameElement>(null);
	const [frameReady, setFrameReady] = useState(false);
	const [status, setStatus] = useState<Status | "ready">({ state: "loading" });

	useEffect(() => {
		if (isStatus(bytes)) {
			if (bytes.state === "failed") setStatus(bytes);
			return;
		}
		const doc = frame.current?.contentDocument;
		if (!frameReady || !doc) return;
		let live = true;
		(async () => {
			try {
				const { renderAsync } = await import("docx-preview");
				// Rendered into a detached host and swapped in only if still current, so a
				// re-run (Strict Mode, a new file) can never leave two copies in the frame.
				// The document's own <style> elements go into the same host.
				const host = doc.createElement("div");
				await renderAsync(bytes.buffer, host, host, {
					className: "docx",
					inWrapper: true,
					breakPages: true,
					ignoreLastRenderedPageBreak: true,
					useBase64URL: true,
					renderChanges: false,
					renderComments: false,
					experimental: false,
				});
				if (!live) return;
				doc.body.replaceChildren(host);
				setStatus("ready");
			} catch {
				if (live) setStatus({ state: "failed", message: "This Word file could not be read. It may be damaged or password-protected — download it to open it in Word." });
			}
		})();
		return () => {
			live = false;
		};
	}, [bytes, frameReady]);

	/*
	  Escape must still close the viewer when focus is inside the preview. The
	  frame is its own document, so a key pressed there never reaches the
	  dialog's listener on this one — and the dialog's first tab stop IS the
	  frame, so focus starts there (QA 2026-11-20: Escape did nothing). The
	  frame shares this origin (sandbox="allow-same-origin", no scripts), so its
	  Escape is re-dispatched from the <iframe> element, where it bubbles up as
	  if pressed on the page.
	*/
	useEffect(() => {
		const element = frame.current;
		const doc = element?.contentDocument;
		if (!frameReady || !element || !doc) return;
		function forwardEscape(event: KeyboardEvent) {
			if (event.key !== "Escape") return;
			element!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
		}
		doc.addEventListener("keydown", forwardEscape);
		return () => doc.removeEventListener("keydown", forwardEscape);
	}, [frameReady]);

	return (
		<div className="relative size-full">
			{status !== "ready" && <div className="absolute inset-0"><StatusPanel status={status} /></div>}
			<iframe
				ref={frame}
				title="Word document preview"
				sandbox="allow-same-origin"
				srcDoc={FRAME_DOC}
				onLoad={() => setFrameReady(true)}
				className={cn("size-full transition-opacity duration-(--duration-enter)", status !== "ready" && "opacity-0")}
			/>
		</div>
	);
}

// ── Excel ───────────────────────────────────────────────────────────────────

export function WorkbookView({ href }: { href: string }) {
	const sheets = useReadFile(href, async (buffer) => (await import("./file-preview-readers")).readWorkbook(buffer));
	const [active, setActive] = useState(0);
	if (isStatus(sheets)) return <StatusPanel status={sheets} />;
	const sheet: Sheet = sheets[Math.min(active, sheets.length - 1)];

	return (
		<div className="flex size-full flex-col">
			{sheets.length > 1 && (
				<div className="flex shrink-0 gap-1 overflow-x-auto border-b bg-card px-2" role="group" aria-label="Sheets">
					{sheets.map((s, index) => (
						<button
							key={`${s.name}-${index}`}
							type="button"
							aria-pressed={index === active}
							onClick={() => setActive(index)}
							className={cn(
								"-mb-px min-h-10 shrink-0 border-b-2 px-3 text-sm whitespace-nowrap transition-colors duration-(--duration-fast) focus-visible:outline-3 focus-visible:outline-ring",
								index === active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
							)}
						>
							{s.name}
						</button>
					))}
				</div>
			)}
			<div className="min-h-0 flex-1 overflow-auto bg-card" tabIndex={0} aria-label={`Sheet ${sheet.name}`}>
				{sheet.columns === 0 ? (
					<p className="p-6 text-center text-sm text-muted-foreground">This sheet is empty.</p>
				) : (
					<table className="border-separate border-spacing-0 text-sm">
						<caption className="sr-only">{sheet.name}</caption>
						<thead>
							<tr>
								<th className="sticky top-0 left-0 z-20 border-r border-b bg-muted px-2" />
								{Array.from({ length: sheet.columns }, (_, column) => (
									<th key={column} scope="col" className="num sticky top-0 z-10 min-w-20 border-r border-b bg-muted px-2 py-1 text-center text-xs font-medium text-muted-foreground">{columnLabel(column)}</th>
								))}
							</tr>
						</thead>
						<tbody>
							{sheet.rows.map((row, index) => (
								<tr key={index}>
									<th scope="row" className="num sticky left-0 z-10 border-r border-b bg-muted px-2 text-right text-xs font-medium text-muted-foreground">{index + 1}</th>
									{Array.from({ length: sheet.columns }, (_, column) => {
										const cell = row[column];
										return (
											<td key={column} className={cn("max-w-80 truncate border-r border-b px-2 py-1 whitespace-nowrap", cell?.numeric && "num text-right")} title={cell && cell.text.length > 40 ? cell.text : undefined}>
												{cell?.text}
											</td>
										);
									})}
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>
			{sheet.truncated && <Note>Only the first 1,000 rows and 60 columns are shown. Download the file to see all of it.</Note>}
			<Note>Values only — formatting, formulas and charts are not shown here.</Note>
		</div>
	);
}

// ── PowerPoint ──────────────────────────────────────────────────────────────

function SlideImage({ blob, alt }: { blob: Blob; alt: string }) {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		const next = URL.createObjectURL(blob);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [blob]);
	// eslint-disable-next-line @next/next/no-img-element -- a local blob from the file being viewed.
	return url ? <img src={url} alt={alt} className="max-h-72 w-auto max-w-full rounded border bg-white object-contain" /> : null;
}

export function SlidesView({ href }: { href: string }) {
	const slides = useReadFile(href, async (buffer) => (await import("./file-preview-readers")).readPresentation(buffer));
	if (isStatus(slides)) return <StatusPanel status={slides} />;
	return (
		<div className="flex size-full flex-col">
			<ol className="min-h-0 flex-1 space-y-3 overflow-auto p-3" tabIndex={0} aria-label="Slides">
				{slides.map((slide: Slide, index) => (
					<li key={index} className="rounded-lg border bg-card p-4">
						<p className="eyebrow">Slide {index + 1}</p>
						{slide.title && <h3 className="mt-1 text-base font-semibold tracking-tight text-balance">{slide.title}</h3>}
						{slide.paragraphs.length > 0 && (
							<div className="mt-2 space-y-1.5 text-sm leading-relaxed break-words">
								{slide.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
							</div>
						)}
						{slide.images.length > 0 && (
							<div className="mt-3 flex flex-wrap gap-3">
								{slide.images.map((blob, i) => <SlideImage key={i} blob={blob} alt={`Picture ${i + 1} on slide ${index + 1}`} />)}
							</div>
						)}
						{!slide.title && !slide.paragraphs.length && !slide.images.length && <p className="mt-1 text-sm text-muted-foreground">No text or pictures on this slide.</p>}
						{slide.skippedImages > 0 && <p className="mt-2 text-xs text-muted-foreground">{slide.skippedImages === 1 ? "1 picture" : `${slide.skippedImages} pictures`} in a format the browser cannot show.</p>}
					</li>
				))}
			</ol>
			<Note>Simplified view — each slide&apos;s text and pictures in order. Layout, colours and animations are not shown; download the file to see the slides as designed.</Note>
		</div>
	);
}

// ── ZIP ─────────────────────────────────────────────────────────────────────

export function ArchiveView({ href }: { href: string }) {
	const entries = useReadFile(href, async (buffer) => (await import("./file-preview-readers")).readArchive(buffer));
	if (isStatus(entries)) return <StatusPanel status={entries} />;
	const files = entries.filter((e: ArchiveEntry) => !e.folder);
	return (
		<div className="flex size-full flex-col">
			<p className="shrink-0 border-b bg-card px-3 py-2 text-xs text-muted-foreground">
				<span className="num">{files.length}</span> {files.length === 1 ? "file" : "files"} in this archive
			</p>
			{entries.length === 0 ? (
				<p className="p-6 text-center text-sm text-muted-foreground">This archive is empty.</p>
			) : (
				<ul className="min-h-0 flex-1 divide-y overflow-auto bg-card" tabIndex={0} aria-label="Archive contents">
					{entries.map((entry) => {
						const parts = entry.path.replace(/\/$/, "").split("/");
						const Icon = entry.folder ? Folder : File;
						return (
							<li key={entry.path} className="flex items-center gap-2 py-1.5 pr-3 text-sm" style={{ paddingLeft: `${0.75 + (parts.length - 1) * 1.25}rem` }}>
								<Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
								<span className={cn("min-w-0 flex-1 truncate", entry.folder && "font-medium")} title={entry.path}>{parts.at(-1)}</span>
								{!entry.folder && entry.size !== null && <span className="num shrink-0 text-xs text-muted-foreground">{formatFileSize(entry.size)}</span>}
								<span className="num hidden shrink-0 text-xs text-muted-foreground sm:inline">{formatDate(entry.modified)}</span>
							</li>
						);
					})}
				</ul>
			)}
			<Note>Contents only — nothing inside the archive is opened. Download it to use the files.</Note>
		</div>
	);
}
