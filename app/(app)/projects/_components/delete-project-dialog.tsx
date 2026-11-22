"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useEffect, useState } from "react";

import { FormAlert } from "@/components/form-alert";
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
import { deleteArchivedProject } from "@/lib/server/projects/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/projects";

import { closeProjectDrawer } from "../../_components/project-drawer-link";

/**
 * Permanent deletion of an archived project (2026-11-22, the user's call).
 * The one irreversible action on a project card, so it confirms and says
 * exactly what goes — including the file count — with the safe choice first.
 * The rule for who sees it is `canDeleteProject` in `lib/project-lifecycle.ts`.
 */
export function DeleteProjectDialog({ projectId, projectName, files }: { projectId: string; projectName: string; files: number }) {
	const [open, setOpen] = useState(false);
	const [state, formAction, pending] = useActionState(deleteArchivedProject.bind(null, projectId), EMPTY_ACTION_STATE);

	useEffect(() => {
		if (!state.ok) return;
		setOpen(false);
		// If this project's drawer is open, it now points at nothing.
		if (new URLSearchParams(window.location.search).get("project") === projectId) closeProjectDrawer();
	}, [state, projectId]);

	return (
		<Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next); }}>
			<DialogTrigger render={<Button variant="destructive" size="sm" />}>
				<Trash2 aria-hidden="true" />Delete<span className="sr-only"> {projectName}</span>
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete “{projectName}” permanently?</DialogTitle>
					<DialogDescription>This cannot be undone.</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 text-sm">
					<div>
						<p className="font-medium">What is deleted</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							<li>The project and its description.</li>
							<li>
								{files === 0 ? "It has no files." : <><span className="num font-medium text-foreground">{files}</span> {files === 1 ? "file" : "files"}, with every earlier version, removed from the server.</>}
							</li>
							<li>Any old progress reports filed under it.</li>
						</ul>
					</div>
					<p className="leading-relaxed text-muted-foreground">
						Only a backup can bring it back. The deletion is recorded against your name. To keep it out of the way without losing anything, leave it archived.
					</p>
				</div>

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<DialogFooter>
					<Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
						Keep archived
					</Button>
					<form action={formAction} aria-busy={pending}>
						<Button type="submit" variant="destructive" disabled={pending}>
							{pending ? "Deleting…" : "Delete permanently"}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
