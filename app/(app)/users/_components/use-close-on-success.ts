"use client";

import { useState } from "react";

import type { UserActionState } from "@/lib/types/users";

/**
 * Close a dialog when its action succeeds, and leave it open when it does not.
 *
 * 🔴 IT ADJUSTS STATE DURING RENDER, NOT IN AN EFFECT, AND THAT IS THE POINT.
 * `useEffect(() => { if (state.ok) setOpen(false) })` is the obvious version and
 * it is wrong twice over: it renders the success state once before closing, so
 * the dialog visibly flashes its old contents, and it trips
 * `react-hooks/set-state-in-effect` because it is a cascading render. React's
 * documented pattern for "adjust state when a value changes" is exactly this —
 * compare against the previous value during render and set both.
 *
 * ── WHY NOT THE `requestedOpen && !state.ok` DERIVATION ───────────────────
 * `archive-project-dialog.tsx` derives openness that way, and it is correct
 * THERE because archiving a project happens once. Here an administrator invites
 * several people in a row, and a latched `state.ok` would make the dialog
 * refuse to reopen after the first success — with nothing on screen to say why.
 * Comparing the action state by identity handles the repeat case, because
 * `useActionState` hands back a fresh object for every submission.
 *
 * A REJECTED action deliberately keeps the dialog open with the typed values
 * intact: closing a form on failure throws away the work and hides the
 * explanation in the same gesture.
 */
export function useCloseOnSuccess(state: UserActionState): {
	open: boolean;
	setOpen: (next: boolean) => void;
} {
	const [open, setOpen] = useState(false);
	const [seen, setSeen] = useState(state);

	if (state !== seen) {
		setSeen(state);
		if (state.ok && open) setOpen(false);
	}

	return { open, setOpen };
}
