"use client";

import { CloudUpload } from "lucide-react";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { MAX_FILES_PER_BATCH, ACCEPTED_FILES } from "@/lib/upload-queue";
import { cn } from "@/lib/utils";

export const ACCEPTED_SUMMARY = "PDF, Word, Excel, PowerPoint, images (JPG, PNG, WebP) and ZIP · up to 20 MB each";

/**
 * Drop files here, or browse. The whole zone is a drop target and the button
 * is the keyboard and touch path (a phone's picker also offers the camera,
 * because images are accepted). It only hands files over; checking, preview
 * and sending are the caller's.
 */
export function FileDropZone({ onFiles, disabled, compact = false, className }: {
	onFiles: (files: File[]) => void;
	disabled?: boolean;
	compact?: boolean;
	className?: string;
}) {
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);

	return (
		<div
			onDragOver={(event) => { event.preventDefault(); if (!disabled) setOver(true); }}
			onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false); }}
			onDrop={(event) => {
				event.preventDefault();
				setOver(false);
				if (!disabled && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
			}}
			className={cn(
				"flex flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-colors duration-(--duration-fast)",
				compact ? "gap-2 px-4 py-5" : "gap-3 px-6 py-10",
				over ? "border-primary bg-secondary" : "border-input bg-muted/30",
				disabled && "opacity-60",
				className,
			)}
		>
			<span aria-hidden="true" className={cn("inline-flex items-center justify-center rounded-full bg-secondary text-primary", compact ? "size-10" : "size-14")}>
				<CloudUpload className={compact ? "size-5" : "size-7"} />
			</span>
			<div className="space-y-1">
				<p className="text-sm font-medium">{over ? "Drop to add" : "Drag files here"}</p>
				<p id={`${id}-hint`} className="text-xs text-muted-foreground text-pretty">{ACCEPTED_SUMMARY}</p>
			</div>
			<Button type="button" variant="outline" size={compact ? "sm" : "default"} disabled={disabled} aria-describedby={`${id}-hint`} onClick={() => input.current?.click()}>
				Browse files
			</Button>
			<input
				ref={input}
				type="file"
				multiple
				accept={ACCEPTED_FILES}
				className="sr-only"
				tabIndex={-1}
				aria-hidden="true"
				onChange={(event) => {
					if (event.target.files?.length) onFiles(Array.from(event.target.files).slice(0, MAX_FILES_PER_BATCH));
					event.target.value = "";
				}}
			/>
		</div>
	);
}
