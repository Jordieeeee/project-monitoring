"use client";

import { AlertCircle, CheckCircle2, ChevronDown, LoaderCircle, RotateCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { FileIcon, mimeFromName } from "@/components/file-icon";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/attachments";
import { defaultTitle, fileProblem, UNCONFIRMED_MESSAGE } from "@/lib/upload-queue";
import { cn } from "@/lib/utils";

/*
  THE UPLOAD TRAY (2026-11-19).

  Uploads belong to the app shell, not to a page — the Google Drive model. A
  person creates a project, lands straight on Projects with the project already
  listed, and the files keep uploading in this corner while they look around.
  The provider sits in the (app) layout, which survives client navigation, so
  the File objects and the running request survive it too.

  Files go ONE AT A TIME to /uploads with XMLHttpRequest, for three reasons:
  real byte progress (fetch has none); the server accepts two concurrent
  uploads per process, so a parallel batch would mostly be refused as "busy";
  and each file keeps its own operation id, so a retry of a file whose answer
  was lost is recognised by the server rather than saved twice.

  Every refusal is shown on its row with a Retry. A full page reload abandons
  what has not been sent, so the browser asks first while anything is queued.
*/

export type UploadTarget = { projectId: string; projectName: string };
export type ReplaceTarget = UploadTarget & { documentId: string; expectedVersion: number; note?: string };

type Job = {
	key: string;
	file: File;
	projectId: string;
	projectName: string;
	documentId?: string;
	expectedVersion?: number;
	note?: string;
	operationId: string;
	status: "queued" | "uploading" | "checking" | "saved" | "failed";
	progress: number;
	message?: string;
};

type TrayApi = {
	/** Queues new files for a project. Returns the names that were refused, with reasons. */
	upload: (files: File[], target: UploadTarget) => string[];
	/** Queues one file as a new version of an existing file. */
	replace: (file: File, target: ReplaceTarget) => string | null;
	/** Jobs for one project that are not yet saved, for showing "uploading" inline. */
	pendingFor: (projectId: string) => number;
};

const TrayContext = createContext<TrayApi | null>(null);

export function useUploads(): TrayApi {
	const api = useContext(TrayContext);
	if (!api) throw new Error("useUploads must be used inside <UploadTrayProvider>.");
	return api;
}

/** Fired after each saved file so open views (the project drawer) can reload. */
export const UPLOADS_CHANGED = "twd:uploads-changed";

// getRandomValues works on plain-HTTP LAN origins, unlike randomUUID.
function operationId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6] & 15) | 64;
	bytes[8] = (bytes[8] & 63) | 128;
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function send(job: Job, onProgress: (fraction: number) => void): Promise<{ ok: boolean; message?: string; formError?: string }> {
	return new Promise((resolve, reject) => {
		const data = new FormData();
		data.set("projectId", job.projectId);
		data.set("projectTitle", job.projectName);
		data.set("documentId", job.documentId ?? "");
		data.set("expectedVersion", String(job.expectedVersion ?? 0));
		data.set("operationId", job.operationId);
		data.set("title", job.documentId ? job.file.name : defaultTitle(job.file.name));
		data.set("description", "");
		data.set("replacementNote", job.note ?? "");
		data.set("file", job.file, job.file.name);
		const xhr = new XMLHttpRequest();
		xhr.open("POST", "/uploads");
		xhr.responseType = "json";
		xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
		xhr.upload.onload = () => onProgress(1);
		xhr.onload = () => {
			// A redirect to /login (expired session, or a pending password change)
			// arrives as HTML, which JSON parsing turns into null.
			if (xhr.response && typeof xhr.response === "object") resolve(xhr.response);
			else reject(new Error("unconfirmed"));
		};
		xhr.onerror = () => reject(new Error("network"));
		xhr.onabort = () => reject(new Error("aborted"));
		xhr.send(data);
	});
}

export function UploadTrayProvider({ children }: { children: ReactNode }) {
	const router = useRouter();
	const [jobs, setJobs] = useState<Job[]>([]);
	const [collapsed, setCollapsed] = useState(false);
	const running = useRef(false);
	// The ref is the source of truth and state mirrors it, so the sequential
	// runner below always reads the queue as it is now, not as of a render.
	const jobsRef = useRef<Job[]>([]);
	const commit = useCallback((next: (current: Job[]) => Job[]) => {
		jobsRef.current = next(jobsRef.current);
		setJobs(jobsRef.current);
	}, []);
	const patch = useCallback((key: string, change: Partial<Job>) => {
		commit((current) => current.map((job) => (job.key === key ? { ...job, ...change } : job)));
	}, [commit]);

	const pump = useCallback(async () => {
		if (running.current) return;
		running.current = true;
		let savedAny = false;
		try {
			for (;;) {
				const next = jobsRef.current.find((job) => job.status === "queued");
				if (!next) break;
				patch(next.key, { status: "uploading", progress: 0, message: undefined });
				try {
					// Progress events arrive many times a second; re-render the tray only
					// when the shown percentage actually moves.
					let shown = -1;
					const result = await send(next, (fraction) => {
						const percent = Math.floor(fraction * 100);
						if (percent === shown) return;
						shown = percent;
						patch(next.key, fraction >= 1 ? { status: "checking", progress: 1 } : { progress: fraction });
					});
					if (result.ok) {
						patch(next.key, { status: "saved", progress: 1, message: undefined });
						// The open drawer reloads its own file list (one query) per file;
						// the page behind it is refreshed once, when the queue drains.
						window.dispatchEvent(new CustomEvent(UPLOADS_CHANGED, { detail: { projectId: next.projectId } }));
						savedAny = true;
					} else {
						patch(next.key, { status: "failed", message: result.formError ?? "The file could not be saved." });
					}
				} catch {
					patch(next.key, { status: "failed", message: UNCONFIRMED_MESSAGE });
				}
			}
		} finally {
			running.current = false;
			// One server refresh per batch, not per file: twenty files used to
			// re-render the whole shell (sidebar, grid, counts) twenty times while
			// the next upload was competing for the same connection.
			if (savedAny) router.refresh();
		}
	}, [patch, router]);


	useEffect(() => {
		if (jobs.some((job) => job.status === "queued") && !running.current) void pump();
	}, [jobs, pump]);

	const busy = jobs.some((job) => job.status === "queued" || job.status === "uploading" || job.status === "checking");
	useEffect(() => {
		if (!busy) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [busy]);

	const api = useMemo<TrayApi>(() => ({
		upload(files, target) {
			const refused: string[] = [];
			const added: Job[] = [];
			for (const file of files) {
				const problem = fileProblem(file);
				if (problem) { refused.push(`${file.name}: ${problem}.`); continue; }
				added.push({ key: `${operationId()}`, file, ...target, operationId: operationId(), status: "queued", progress: 0 });
			}
			if (added.length) { commit((current) => [...current, ...added]); setCollapsed(false); }
			return refused;
		},
		replace(file, target) {
			const problem = fileProblem(file);
			if (problem) return `${file.name}: ${problem}.`;
			commit((current) => [...current, { key: operationId(), file, ...target, operationId: operationId(), status: "queued", progress: 0 }]);
			setCollapsed(false);
			return null;
		},
		pendingFor: (projectId) => jobsRef.current.filter((job) => job.projectId === projectId && job.status !== "saved" && job.status !== "failed").length,
	}), [commit]);

	// A tray that only says "all done" covers the bottom of whatever is under
	// it — in the project drawer, the newest file's View/Download/⋯ controls.
	// Once every file is saved and nothing failed, it clears itself; a failure
	// keeps it open, because that is a message somebody has to act on.
	const allSaved = jobs.length > 0 && jobs.every((job) => job.status === "saved");
	useEffect(() => {
		if (!allSaved) return;
		const timer = window.setTimeout(() => commit((current) => (current.every((job) => job.status === "saved") ? [] : current)), 6000);
		return () => window.clearTimeout(timer);
	}, [allSaved, jobs.length, commit]);

	const saved = jobs.filter((job) => job.status === "saved").length;
	const failed = jobs.filter((job) => job.status === "failed").length;
	const active = jobs.length - saved - failed;
	const heading = active
		? `Uploading ${saved + failed + 1} of ${jobs.length}`
		: failed
			? `${failed} ${failed === 1 ? "upload" : "uploads"} need attention`
			: `${saved} ${saved === 1 ? "file" : "files"} uploaded`;

	return (
		<TrayContext.Provider value={api}>
			{children}
			{jobs.length > 0 && (
				<section
					aria-label="Uploads"
					className="fixed right-4 bottom-4 z-[65] w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-xl pb-safe max-sm:bottom-20"
				>
					<header className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2.5">
						{active ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-primary motion-reduce:animate-none" />
							: failed ? <AlertCircle aria-hidden="true" className="size-4 text-destructive" />
							: <CheckCircle2 aria-hidden="true" className="size-4 text-status-completed-foreground" />}
						<h2 className="min-w-0 flex-1 truncate text-sm font-semibold" aria-live="polite">{heading}</h2>
						<Button type="button" variant="ghost" size="icon" className="size-8" aria-expanded={!collapsed} aria-label={collapsed ? "Show uploads" : "Hide uploads"} onClick={() => setCollapsed((value) => !value)}>
							<ChevronDown aria-hidden="true" className={cn("transition-transform duration-(--duration-fast)", collapsed && "rotate-180")} />
						</Button>
						<Button type="button" variant="ghost" size="icon" className="size-8" disabled={active > 0} aria-label="Close uploads" title={active ? "Wait for uploads to finish" : undefined} onClick={() => commit(() => [])}>
							<X aria-hidden="true" />
						</Button>
					</header>
					{!collapsed && (
						<ul className="max-h-80 divide-y overflow-y-auto">
							{jobs.map((job) => (
								<li key={job.key} className="flex items-start gap-3 px-4 py-3">
									<FileIcon mimeType={job.file.type || mimeFromName(job.file.name)} size="sm" />
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-medium" title={job.file.name}>{job.file.name}</p>
										<p className="truncate text-xs text-muted-foreground">
											{job.documentId ? "New version · " : ""}{job.projectName} · {formatFileSize(job.file.size)}
										</p>
										{(job.status === "uploading" || job.status === "checking" || job.status === "queued") && (
											<div className="mt-2">
												<div
													role="progressbar"
													aria-label={`Uploading ${job.file.name}`}
													aria-valuemin={0}
													aria-valuemax={100}
													aria-valuenow={Math.round(job.progress * 100)}
													className="h-1.5 overflow-hidden rounded-full bg-muted"
												>
													<div className={cn("h-full rounded-full bg-primary transition-[width] duration-150", job.status === "checking" && "animate-pulse motion-reduce:animate-none")} style={{ width: `${Math.max(job.status === "queued" ? 0 : 4, job.progress * 100)}%` }} />
												</div>
												<p className="mt-1 text-xs text-muted-foreground">
													{job.status === "queued" ? "Waiting…" : job.status === "checking" ? "Checking for malware…" : `${Math.round(job.progress * 100)}%`}
												</p>
											</div>
										)}
										{job.status === "failed" && <p className="mt-1 text-xs leading-relaxed text-destructive">{job.message}</p>}
									</div>
									{job.status === "saved" && <CheckCircle2 aria-label="Saved" className="mt-1 size-5 shrink-0 text-status-completed-foreground" />}
									{job.status === "failed" && (
										<Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => patch(job.key, { status: "queued", progress: 0, message: undefined })}>
											<RotateCw aria-hidden="true" />Retry
										</Button>
									)}
								</li>
							))}
						</ul>
					)}
				</section>
			)}
		</TrayContext.Provider>
	);
}
