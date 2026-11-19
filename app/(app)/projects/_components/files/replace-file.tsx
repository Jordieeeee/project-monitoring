"use client";

import { RefreshCw } from "lucide-react";
import { useId, useRef, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUploads } from "@/components/upload-tray";
import { ACCEPTED_FILES } from "@/lib/upload-queue";

/**
 * Upload a new version through the same tray as every other upload, so it
 * shows the same progress and the same failures. The note is optional; every
 * earlier version stays on record either way.
 */
export function ReplaceFile({ projectId, projectName, documentId, currentVersion }: { projectId: string; projectName: string; documentId: string; currentVersion: number }) {
	const id = useId();
	const uploads = useUploads();
	const notify = useNotify();
	const input = useRef<HTMLInputElement>(null);
	const [note, setNote] = useState("");
	const [problem, setProblem] = useState<string | null>(null);

	return (
		<div className="space-y-3">
			<label htmlFor={`${id}-note`} className="block space-y-1.5 text-sm">
				<span className="font-medium">What changed? <span className="font-normal text-muted-foreground">(optional)</span></span>
				<Input id={`${id}-note`} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Signed copy replaces the draft" />
			</label>
			{problem && <FormAlert>{problem}</FormAlert>}
			<Button type="button" variant="outline" onClick={() => input.current?.click()}>
				<RefreshCw aria-hidden="true" />Choose the new file…
			</Button>
			<input
				ref={input}
				type="file"
				accept={ACCEPTED_FILES}
				className="sr-only"
				tabIndex={-1}
				aria-hidden="true"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (!file) return;
					const refused = uploads.replace(file, { projectId, projectName, documentId, expectedVersion: currentVersion, note: note.trim() });
					setProblem(refused);
					if (!refused) { setNote(""); notify({ title: "Uploading new version", description: `${file.name}. Progress is in the corner of the screen.` }); }
				}}
			/>
		</div>
	);
}
