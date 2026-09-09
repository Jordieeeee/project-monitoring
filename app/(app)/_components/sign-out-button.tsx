"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { LoadingDots } from "@/components/loading-dots";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { signOut } from "@/lib/server/auth/actions";

/**
 * Sign out, behind a confirmation.
 *
 * WHY THIS ASKS. The control sits in the header of every screen, a few pixels
 * from the theme toggle and the navigation — including on a phone, where it is
 * in the same panel as the nav links. The cost of a mis-tap is not just
 * re-authenticating: an SLW submitter is typically half-way through the one
 * report they file each month, and that draft lives in React state until
 * "Save draft" is pressed. Signing out throws it away with no warning and no
 * way back. So the dialog names that risk rather than just asking "are you
 * sure", which is a question nobody reads.
 *
 * It follows the confirmation pattern already used for archiving a project,
 * approving and returning a report, and removing an attachment — same
 * primitive, same shape, same two-button footer where the safe option is on
 * the left and reads as an action ("Stay signed in"), not as a dismissal.
 *
 * `useFormStatus` only reports on the form it is rendered inside, so both
 * buttons live within the `<form>`: that is what lets the cancel button
 * disable itself while the sign-out is in flight, instead of offering an
 * escape that no longer exists.
 */

function ConfirmButtons({ onCancel }: { onCancel: () => void }) {
	const { pending } = useFormStatus();

	return (
		<DialogFooter>
			<Button
				type="button"
				variant="outline"
				onClick={onCancel}
				disabled={pending}
			>
				Stay signed in
			</Button>
			<Button type="submit" disabled={pending} aria-busy={pending || undefined}>
				{pending ? (
					<>
						{/*
						  Same treatment as the sign-in button, for the same reason: the
						  action revokes the session globally and then redirects, so the
						  wait is a round trip this button cannot shorten. The dots carry
						  it; `sr-only` keeps "Signing out…" as the accessible name, and
						  `motion-reduce:not-sr-only` puts the words back on screen for
						  anyone who would otherwise see three frozen dots.
						*/}
						<LoadingDots className="motion-reduce:hidden" />
						<span className="sr-only motion-reduce:not-sr-only">
							Signing out{"\u2026"}
						</span>
					</>
				) : (
					"Sign out"
				)}
			</Button>
		</DialogFooter>
	);
}

/**
 * The confirmation on its own, with its open state supplied by the caller.
 *
 * WHY IT IS SEPARABLE FROM ITS TRIGGER. The account menu opens this from
 * inside a popover, and a dialog rendered *within* that popover would be
 * destroyed the moment it opened: focus moving into the dialog closes the
 * popover, and closing the popover unmounts its children. So the menu renders
 * this as a SIBLING of the popover and only flips the flag. `SignOutButton`
 * below keeps the plain trigger-plus-dialog shape for the mobile panel, which
 * has no such problem.
 */
export function SignOutDialog({
	open,
	onOpenChange,
	userName,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	userName?: string;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Sign out?</DialogTitle>
					<DialogDescription>
						{userName
							? `You are signed in as ${userName}. You will need your password to get back in.`
							: "You will need your password to get back in."}
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-3 text-sm">
					<p className="leading-relaxed text-muted-foreground text-pretty">
						Anything you have typed but not saved will be lost — a progress
						report you have not pressed <strong>Save draft</strong> on, or a
						project you have not registered yet.
					</p>
					<p className="leading-relaxed text-muted-foreground text-pretty">
						Saved drafts, submitted reports and approved records are unaffected.
					</p>
				</div>

				{/* Both buttons inside the form, so `useFormStatus` governs both. */}
				<form action={signOut}>
					<ConfirmButtons onCancel={() => onOpenChange(false)} />
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function SignOutButton({ userName }: { userName?: string }) {
	const [open, setOpen] = useState(false);

	return (
		<>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				Sign out
			</Button>
			<SignOutDialog
				open={open}
				onOpenChange={setOpen}
				userName={userName}
			/>
		</>
	);
}
