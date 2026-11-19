"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";

import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { EMPTY_ACTION_STATE, type ActionState } from "@/lib/types/forms";

/**
 * A consequential action confirmed in the product's own dialog, never the
 * browser's `confirm()` (2026-11-19). The native box cannot be styled, cannot
 * say more than one line, puts the safe choice wherever the OS decides, and
 * looked like nothing else in this product — every other removal (projects,
 * sign-out, archiving) already used this shape.
 *
 * The dialog stays open on a refusal so the reason is read where the decision
 * was taken, and closes on success.
 */
export function ConfirmActionDialog({
	action,
	trigger,
	triggerVariant = "outline",
	title,
	description,
	details,
	confirmLabel,
	pendingLabel,
	cancelLabel = "Cancel",
	destructive = false,
	hidden,
}: {
	action: (state: ActionState, form: FormData) => Promise<ActionState>;
	trigger: ReactNode;
	triggerVariant?: "outline" | "ghost" | "destructive" | "default";
	title: string;
	description: string;
	details?: ReactNode;
	confirmLabel: string;
	pendingLabel: string;
	cancelLabel?: string;
	destructive?: boolean;
	/** Hidden form fields sent with the confirmation, e.g. an `intent`. */
	hidden?: Record<string, string>;
}) {
	const [requestedOpen, setRequestedOpen] = useState(false);
	const [state, submit, pending] = useActionState(action, EMPTY_ACTION_STATE);
	// Close on success with an effect rather than gating `open` on `!state.ok`:
	// a gate stays shut forever once `ok` is true, so a reused instance (trash,
	// then restore, on the same page) could never open again.
	useEffect(() => {
		if (state.ok) setRequestedOpen(false);
	}, [state]);
	return (
		<Dialog open={requestedOpen} onOpenChange={(open) => { if (!pending) setRequestedOpen(open); }}>
			<DialogTrigger
				render={<Button variant={triggerVariant} className={destructive && triggerVariant === "ghost" ? "text-destructive hover:bg-destructive/10 hover:text-destructive" : undefined} />}
			>
				{trigger}
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				{details && <div className="text-sm text-muted-foreground">{details}</div>}
				{state.formError && <FormAlert>{state.formError}</FormAlert>}
				<DialogFooter>
					<DialogClose render={<Button variant="outline" disabled={pending} />}>{cancelLabel}</DialogClose>
					<form action={submit} aria-busy={pending}>
						{Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
						<Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
							{pending ? pendingLabel : confirmLabel}
						</Button>
					</form>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
