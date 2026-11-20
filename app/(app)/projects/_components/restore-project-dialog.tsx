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
import { unarchiveProject } from "@/lib/server/projects/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/projects";

/**
 * The other half of archiving. It still confirms — restoring is not destructive
 * but it IS outward-facing: the project reappears to South Luzon Water, who can
 * file against it again, and the periods that elapsed while it was archived
 * become overdue on the dashboard the moment it is back. Somebody should mean
 * it. No `destructive` variant anywhere in this dialog; nothing here is lost.
 */
export function RestoreProjectDialog({
	projectId,
	projectName,
	label = "Restore project",
	variant = "outline",
	size = "default",
	open: openProp,
	onOpenChange,
	onDone,
}: {
	projectId: string;
	projectName: string;
	label?: ReactNode;
	variant?: "outline" | "tinted";
	size?: "default" | "sm";
	/** Controlled from outside (the drawer's actions menu): no trigger is rendered. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Called once the change has been made, e.g. to reload the drawer. */
	onDone?: () => void;
}) {
	const [requestedOpen, setRequestedOpen] = useState(false);
	const [state, formAction, pending] = useActionState(
		unarchiveProject.bind(null, projectId),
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
					<DialogTitle>Restore “{projectName}”?</DialogTitle>
					<DialogDescription>
						Confirm what restoring does before continuing.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 text-sm">
					<div>
						<p className="font-medium">What happens</p>
						<ul className="mt-1.5 list-disc space-y-1.5 pl-5 leading-relaxed text-muted-foreground">
							<li>The project returns to the active registry.</li>
							<li>It becomes editable again by an administrator.</li>
							<li>
								Admin and GM can upload and replace documents. Admin can edit the description and mark the project completed.
							</li>
						</ul>
					</div>
					<p className="text-muted-foreground leading-relaxed">
						It returns to the status it held before it was archived. The
						restoration is recorded against your name.
					</p>
				</div>

				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => setOpen(false)}
						disabled={pending}
					>
						Keep archived
					</Button>
					<form action={formAction}>
						<Button type="submit" disabled={pending}>
							{pending ? "Restoring…" : "Restore project"}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
