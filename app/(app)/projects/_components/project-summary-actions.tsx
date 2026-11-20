"use client";

import { PROJECT_DESCRIPTION_MAX } from "@/lib/constants";
import { Pencil } from "lucide-react";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/form-alert";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { changeCompletion, saveProjectMetadata } from "@/lib/server/projects/internal-actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";
import { cn } from "@/lib/utils";

/*
  The two project edits that lived on the retired project page (2026-11-20),
  now in the drawer. Both call the same Admin-only server actions as before;
  `editable` only decides whether the controls render, the actions decide
  whether the change is allowed.
*/

/** The description, with an inline editor for Admin. */
export function ProjectDescription({ projectId, description, editable, onSaved, children }: {
	projectId: string;
	description: string | null;
	editable: boolean;
	onSaved: () => void;
	/** The read-only text, rendered by the drawer so it can be its accessible description. */
	children: React.ReactNode;
}) {
	const [editing, setEditing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pending, startTransition] = useTransition();

	function save(form: FormData) {
		setError(null);
		startTransition(async () => {
			const result = await saveProjectMetadata(projectId, EMPTY_ACTION_STATE, form);
			if (result.ok) {
				setEditing(false);
				onSaved();
			} else {
				setError(result.formError ?? "The description could not be saved.");
			}
		});
	}

	if (!editing) {
		return (
			<div className="space-y-1.5">
				{children}
				{editable && (
					<button
						type="button"
						onClick={() => setEditing(true)}
						className="-ml-2 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:bg-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						<Pencil aria-hidden="true" className="size-3.5" />
						{description ? "Edit description" : "Add a description"}
					</button>
				)}
			</div>
		);
	}

	return (
		<form action={save} className="space-y-3">
			<label htmlFor="drawer-description" className="block text-sm font-medium">Description</label>
			<Textarea id="drawer-description" name="description" defaultValue={description ?? ""} maxLength={PROJECT_DESCRIPTION_MAX} rows={4} autoFocus />
			{error && <FormAlert>{error}</FormAlert>}
			<div className="flex gap-2">
				<Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
				<Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
			</div>
		</form>
	);
}

/**
 * "Mark as completed" for an ongoing project, "Reopen" for a completed one — a
 * plain confirmation. A required note was dropped on 2026-11-20 (the user's
 * call): no screen showed it, and the audit row already names who and when.
 * Opened from the drawer's action buttons, so the caller owns the open state.
 */
export function CompletionDialog({ projectId, projectName, completed, open, onOpenChange, onDone }: {
	projectId: string;
	projectName: string;
	completed: boolean;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onDone: () => void;
}) {
	const [error, setError] = useState<string | null>(null);
	const [pending, startTransition] = useTransition();
	const notify = useNotify();

	function submit(form: FormData) {
		setError(null);
		form.set("intent", completed ? "reopen" : "complete");
		startTransition(async () => {
			const result = await changeCompletion(projectId, EMPTY_ACTION_STATE, form);
			if (result.ok) {
				onOpenChange(false);
				notify({ title: completed ? "Project reopened" : "Project marked completed", description: projectName });
				onDone();
			} else {
				setError(result.formError ?? "The project could not be updated.");
			}
		});
	}

	return (
		<Dialog open={open} onOpenChange={(next) => { if (!pending) { setError(null); onOpenChange(next); } }}>
			<DialogContent className="sm:max-w-md">
				<form action={submit} className="contents">
					<DialogHeader>
						<DialogTitle>{completed ? `Reopen “${projectName}”?` : `Mark “${projectName}” as completed?`}</DialogTitle>
						<DialogDescription>
							{completed
								? "The project returns to Ongoing, and its files and description can be changed again. Its history is unchanged."
								: "The project moves to Completed and becomes read-only: its files can be viewed and downloaded, but nothing can be uploaded, replaced, renamed or deleted until it is reopened. Its files and history are unchanged."}
						</DialogDescription>
						<p className="text-xs text-muted-foreground">This change is recorded in the project’s audit trail under your name.</p>
					</DialogHeader>
					{error && <FormAlert>{error}</FormAlert>}
					<DialogFooter>
						<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
						<Button type="submit" disabled={pending} className={cn(pending && "cursor-progress")}>
							{pending ? "Saving…" : completed ? "Reopen project" : "Mark as completed"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
