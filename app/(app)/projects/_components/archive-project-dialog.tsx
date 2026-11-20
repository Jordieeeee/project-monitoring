"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";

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
import { FormAlert } from "@/components/form-alert";
import { archiveProject } from "@/lib/server/projects/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/projects";

/**
 * Archiving takes a project out of day-to-day monitoring. Nothing is deleted
 * and it can be put back — `RestoreProjectDialog` is the other half — so the
 * dialog states plainly what happens and what does not.
 *
 * 🔴 `variant` defaults to `outline`, NOT `destructive`, because this now
 * renders once per row on the registry as well as on the project's own page.
 * A column of red buttons reads as a column of delete buttons, and archiving
 * deletes nothing. The red belongs on the confirm button inside the dialog,
 * where the decision is actually taken — the trigger only opens a question.
 */
export function ArchiveProjectDialog({
	projectId,
	projectName,
	label = "Archive project",
	variant = "outline",
	size = "default",
	open: openProp,
	onOpenChange,
	onDone,
}: {
	projectId: string;
	projectName: string;
	label?: ReactNode;
	variant?: "outline" | "tinted" | "destructive";
	size?: "default" | "sm";
	/** Controlled from outside (the drawer's actions menu): no trigger is rendered. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Called once the change has been made, e.g. to reload the drawer. */
	onDone?: () => void;
}) {
	const [requestedOpen, setRequestedOpen] = useState(false);
	const [state, formAction, pending] = useActionState(
		archiveProject.bind(null, projectId),
		EMPTY_ACTION_STATE,
	);
	const controlled = openProp !== undefined;
	const setOpen = controlled ? (next: boolean) => onOpenChange?.(next) : setRequestedOpen;

	useEffect(() => {
		if (!state.ok) return;
		if (controlled) onOpenChange?.(false);
		onDone?.();
		// Runs once per successful change; the callbacks are the caller's.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [state]);

	// A successful archive closes the dialog; a rejected one keeps it open with
	// the reason visible.
	const open = (controlled ? Boolean(openProp) : requestedOpen) && !state.ok;

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			{!controlled && (
				<DialogTrigger render={<Button variant={variant} size={size} />}>
					{label}
				</DialogTrigger>
			)}
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Archive “{projectName}”?</DialogTitle>
					<DialogDescription>
						Confirm what archiving does before continuing.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 text-sm">
					<div>
						<p className="font-medium">What happens</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							<li>The project moves out of the active registry.</li>
							<li>It can no longer be edited.</li>
							<li>Project and document changes are paused.</li>
						</ul>
					</div>
					<div>
						<p className="font-medium">What does not happen</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							<li>Nothing is deleted.</li>
							<li>
								The project, documents and historical records remain in
								the record permanently.
							</li>
							<li>
								TWD staff can still open it from the Archived filter at any
								time, and put it back with <strong>Restore</strong>.
							</li>
						</ul>
					</div>
				</div>

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Keep active
					</Button>
					<form action={formAction}>
						<Button type="submit" variant="destructive" disabled={pending}>
							{pending ? "Archiving…" : "Archive project"}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
