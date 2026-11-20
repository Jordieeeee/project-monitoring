"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useEffect, useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deleteUser } from "@/lib/server/users/actions";
import { EMPTY_USER_ACTION_STATE, type UserActionState } from "@/lib/types/users";

/**
 * Says BEFORE the click which of the two outcomes will happen (2026-11-19):
 * an account with no records is erased; one with records keeps its name on
 * its past work and only loses access. The server re-checks inside the
 * transaction, so a sign-in in between cannot erase a row that now has history.
 */
export function DeleteUserDialog({ user }: { user: { id: string; name: string; hasRecords: boolean } }) {
	const [open, setOpen] = useState(false);
	const notify = useNotify();
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Delete ${user.name}`} />}>
				<Trash2 aria-hidden="true" />Delete
			</DialogTrigger>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete {user.name}?</DialogTitle>
					<DialogDescription>
						{user.hasRecords
							? `${user.name} will be signed out everywhere and will no longer be able to sign in. Their uploads and history stay on record under their name, so the account itself is kept but hidden from this list. Their username becomes free for someone else.`
							: `${user.name} has not done anything in the system yet, so the account will be deleted permanently. This cannot be undone.`}
					</DialogDescription>
				</DialogHeader>
				<DeleteForm id={user.id} keep={user.hasRecords} onDone={(message) => { setOpen(false); notify({ title: "User deleted", description: message }); }} />
			</DialogContent>
		</Dialog>
	);
}

function DeleteForm({ id, keep, onDone }: { id: string; keep: boolean; onDone: (message: string) => void }) {
	const [state, submit, pending] = useActionState<UserActionState, FormData>(deleteUser.bind(null, id), EMPTY_USER_ACTION_STATE);
	useEffect(() => {
		if (state.ok && state.message) onDone(state.message);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [state]);
	return (
		<form action={submit} className="space-y-4">
			{state.formError && <FormAlert>{state.formError}</FormAlert>}
			<DialogFooter>
				<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Keep user</DialogClose>
				<Button type="submit" variant="destructive" disabled={pending} aria-busy={pending}>
					{pending ? "Deleting…" : keep ? "Remove access" : "Delete permanently"}
				</Button>
			</DialogFooter>
		</form>
	);
}
