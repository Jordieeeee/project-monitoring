"use client";

import { useActionState, useState } from "react";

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
	size = "default",
}: {
	projectId: string;
	projectName: string;
	label?: string;
	size?: "default" | "sm";
}) {
	const [requestedOpen, setRequestedOpen] = useState(false);
	const [state, formAction, pending] = useActionState(
		unarchiveProject.bind(null, projectId),
		EMPTY_ACTION_STATE,
	);

	const open = requestedOpen && !state.ok;

	return (
		<Dialog open={open} onOpenChange={setRequestedOpen}>
			<DialogTrigger render={<Button variant="outline" size={size} />}>
				{label}
			</DialogTrigger>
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
								South Luzon Water can see it and file progress reports against
								it again.
							</li>
							<li>
								Reporting periods that ended while it was archived will show as
								overdue on the monitoring dashboard.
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
						onClick={() => setRequestedOpen(false)}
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
