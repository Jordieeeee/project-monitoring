"use client";

import { Trash2, Upload } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";

import { AttachmentList } from "@/components/attachment-list";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	ALLOWED_TYPES_SUMMARY,
	ATTACHMENT_ACCEPT,
	MAX_ATTACHMENT_BYTES,
	MAX_ATTACHMENTS_PER_REPORT,
	formatFileSize,
	validateUpload,
} from "@/lib/attachments";
import {
	removeAttachment,
	uploadAttachment,
} from "@/lib/server/attachments/actions";
import type { AttachmentItem } from "@/lib/server/attachments/queries";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";
import { cn } from "@/lib/utils";

/**
 * Attaching evidence to a report that is still editable.
 *
 * THIS IS NOT PART OF THE REPORT FORM. It renders beside it and posts to its
 * own action, so a rejected type, an oversized file or a dropped connection
 * costs the submitter the upload and nothing else — never the figures and
 * narrative they have typed. The report form holds its values in React state,
 * and a Server Action revalidation re-renders the server components around it
 * without remounting it, so those values survive every outcome here.
 *
 * Files upload one at a time, in order, with each file's own outcome shown
 * against it: one bad file in a batch of four does not sink the other three.
 *
 * ON PROGRESS. Server Actions carry no upload-progress signal, and getting a
 * real byte counter would mean uploading through a route handler with XHR —
 * a second mutation path, with the authorization rules written twice. Instead
 * the status is honest about what is known: which file, how big, and where it
 * is in the queue, announced politely as it changes.
 */

type QueueItem = {
	key: string;
	name: string;
	size: number;
	status: "waiting" | "uploading" | "done" | "error";
	error?: string;
};

export function AttachmentPanel({
	reportId,
	attachments,
	canManage,
	lockReason,
}: {
	reportId: string;
	attachments: AttachmentItem[];
	canManage: boolean;
	lockReason: string | null;
}) {
	const inputId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const [queue, setQueue] = useState<QueueItem[]>([]);
	const [dragging, setDragging] = useState(false);
	const [pending, startTransition] = useTransition();

	const remaining = MAX_ATTACHMENTS_PER_REPORT - attachments.length;
	const full = remaining <= 0;

	function announce(items: QueueItem[]) {
		setQueue(items);
	}

	/**
	 * Validate on the client for speed, then upload one by one. The client check
	 * is only to spare a doomed round trip — `uploadAttachment` re-runs the same
	 * rules against the real bytes and is the one that decides.
	 */
	function accept(files: FileList | null) {
		if (!files || files.length === 0 || full) return;

		const chosen = Array.from(files).slice(0, Math.max(remaining, 0));
		const items: QueueItem[] = chosen.map((file, index) => {
			const check = validateUpload({
				name: file.name,
				type: file.type,
				size: file.size,
			});
			return {
				key: `${Date.now()}-${index}-${file.name}`,
				name: file.name,
				size: file.size,
				status: check.ok ? "waiting" : "error",
				error: check.ok ? undefined : check.error,
			};
		});
		announce(items);

		startTransition(async () => {
			const progress = [...items];

			for (let index = 0; index < chosen.length; index += 1) {
				if (progress[index].status === "error") continue;

				progress[index] = { ...progress[index], status: "uploading" };
				announce([...progress]);

				const formData = new FormData();
				formData.set("reportId", reportId);
				formData.set("file", chosen[index]);

				const result = await uploadAttachment(EMPTY_ACTION_STATE, formData);

				progress[index] = result.ok
					? { ...progress[index], status: "done" }
					: {
							...progress[index],
							status: "error",
							error:
								result.formError ??
								"That file could not be attached. Nothing else on this report changed.",
						};
				announce([...progress]);
			}

			if (inputRef.current) inputRef.current.value = "";
		});
	}

	const uploading = queue.filter((item) => item.status === "uploading").length;
	const failed = queue.filter((item) => item.status === "error");
	const succeeded = queue.filter((item) => item.status === "done").length;

	const status = pending
		? `Attaching ${queue.find((item) => item.status === "uploading")?.name ?? "file"}… ${
				succeeded + uploading
			} of ${queue.filter((item) => item.status !== "error").length}`
		: succeeded > 0
			? `${succeeded} ${succeeded === 1 ? "file" : "files"} attached.`
			: "";

	if (!canManage) {
		return (
			<section aria-labelledby="attachments-heading" className="space-y-3">
				<h2 id="attachments-heading" className="text-base font-medium">
					Supporting files
				</h2>
				<AttachmentList
					attachments={attachments}
					emptyMessage="No supporting files were attached to this report."
				/>
				{lockReason && (
					<p className="rounded-lg border border-dashed bg-muted/20 px-4 py-3 text-sm text-muted-foreground text-pretty">
						{lockReason}
					</p>
				)}
			</section>
		);
	}

	return (
		<section aria-labelledby="attachments-heading" className="space-y-4">
			<div className="space-y-1">
				<h2 id="attachments-heading" className="text-base font-medium">
					Supporting files
				</h2>
				<p className="text-sm text-muted-foreground text-pretty">
					Attach the accomplishment report, certifications or site photographs
					behind these figures. TWD reviews them alongside the numbers, and they
					become part of the record when the report is approved.
				</p>
			</div>

			<AttachmentList
				attachments={attachments}
				emptyMessage="Nothing attached yet."
				action={(attachment) => (
					<RemoveButton id={attachment.id} filename={attachment.filename} />
				)}
			/>

			{/* Drop target and picker are the same control: the label covers both. */}
			<div
				onDragOver={(event) => {
					event.preventDefault();
					setDragging(true);
				}}
				onDragLeave={() => setDragging(false)}
				onDrop={(event) => {
					event.preventDefault();
					setDragging(false);
					accept(event.dataTransfer.files);
				}}
				className={cn(
					// Colour only, 120ms. The drop zone must acknowledge the drag
					// instantly; it must not move, because a target that shifts while
					// a file is hovering over it is a target you miss.
					"rounded-xl border border-dashed px-6 py-8 text-center transition-colors duration-(--duration-fast) ease-(--ease-out)",
					dragging
						? "border-foreground bg-muted/60 ring-2 ring-ring/40"
						: "bg-muted/20",
					full && "opacity-60",
				)}
			>
				<Upload
					aria-hidden="true"
					className="mx-auto size-6 text-muted-foreground"
				/>
				<label
					htmlFor={inputId}
					className="mt-3 block cursor-pointer text-sm font-medium underline-offset-4 hover:underline"
				>
					{full
						? `This report already carries ${MAX_ATTACHMENTS_PER_REPORT} files`
						: "Choose files to attach"}
				</label>
				<input
					id={inputId}
					ref={inputRef}
					type="file"
					multiple
					accept={ATTACHMENT_ACCEPT}
					disabled={pending || full}
					onChange={(event) => accept(event.target.files)}
					aria-describedby={`${inputId}-hint`}
					className={cn(
						"mx-auto mt-3 block w-full max-w-sm text-sm text-muted-foreground",
						"file:mr-3 file:rounded-md file:border file:border-border file:bg-background",
						"file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground",
						"hover:file:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
						"disabled:cursor-not-allowed disabled:opacity-50",
					)}
				/>
				<p id={`${inputId}-hint`} className="mt-3 text-xs text-muted-foreground text-pretty">
					{ALLOWED_TYPES_SUMMARY} files, up to{" "}
					{formatFileSize(MAX_ATTACHMENT_BYTES)} each. You can also drag files
					onto this area. {remaining > 0 && `${remaining} remaining.`}
				</p>
			</div>

			{/* One live region for the whole queue, so nothing is announced twice. */}
			<p role="status" aria-live="polite" className="sr-only">
				{status}
			</p>

			{queue.length > 0 && (
				<ul className="space-y-2">
					{queue.map((item) => (
						<li
							key={item.key}
							className={cn(
								"rounded-lg border px-4 py-2.5 text-sm",
								item.status === "error" &&
									"border-destructive/30 bg-destructive/10",
							)}
						>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="min-w-0 flex-1 truncate font-medium">
									{item.name}
								</span>
								<span
									className={cn(
										"text-xs",
										item.status === "error"
											? "font-medium text-destructive"
											: "text-muted-foreground",
									)}
								>
									{item.status === "waiting" && "Waiting"}
									{item.status === "uploading" && "Attaching…"}
									{item.status === "done" && "Attached"}
									{item.status === "error" && "Not attached"}
									{" · "}
									<span className="num">
										{formatFileSize(item.size)}
									</span>
								</span>
							</div>
							{item.error && (
								<p role="alert" className="mt-1 text-sm text-destructive text-pretty">
									{item.error}
								</p>
							)}
						</li>
					))}
				</ul>
			)}

			{failed.length > 0 && !pending && (
				<p className="text-sm text-muted-foreground text-pretty">
					Nothing you typed into the report was affected. Fix the file above and
					attach it again, or carry on and save your draft.
				</p>
			)}
		</section>
	);
}

/**
 * Removing evidence is deliberate, so it asks first — the same confirmation
 * pattern the registry uses before archiving a project.
 */
function RemoveButton({ id, filename }: { id: string; filename: string }) {
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pending, startTransition] = useTransition();

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			{/*
			  🔴 `type="button"` IS LOAD-BEARING, not decoration. This panel now
			  renders INSIDE the report's `<form>` (so that it sits above the action
			  bar), and a button inside a form defaults to `type="submit"` — without
			  this, pressing "Remove" would submit the progress report. Every other
			  button in this file already carries it; this one was relying on the
			  primitive's default while it lived outside any form.
			*/}
			<DialogTrigger
				render={
					<Button
						type="button"
						variant="ghost"
						size="sm"
						aria-label={`Remove ${filename}`}
						disabled={pending}
					/>
				}
			>
				<Trash2 aria-hidden="true" className="size-4" />
				<span className="sr-only sm:not-sr-only sm:ml-1.5">Remove</span>
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Remove this file?</DialogTitle>
					<DialogDescription>
						{filename} will be detached from this report and deleted from
						storage. The removal is recorded in the audit trail. You can attach
						it again while the report is still a draft.
					</DialogDescription>
				</DialogHeader>
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				)}
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Keep it
					</Button>
					<Button
						type="button"
						variant="destructive"
						disabled={pending}
						onClick={() =>
							startTransition(async () => {
								const result = await removeAttachment(
									id,
									EMPTY_ACTION_STATE,
									new FormData(),
								);
								if (result.ok) {
									setOpen(false);
									setError(null);
								} else {
									setError(result.formError ?? "That file could not be removed.");
								}
							})
						}
					>
						{pending ? "Removing…" : "Remove file"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
