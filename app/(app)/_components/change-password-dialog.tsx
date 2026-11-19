"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Field, describedBy } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import { PasswordRequirements } from "@/components/password-requirements";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { confirmFieldError, submitBlockedReason } from "@/lib/password-reset";
import { changePassword } from "@/lib/server/auth/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

/**
 * A signed-in person changes their own password (2026-11-19). The server half,
 * `changePassword`, re-verifies the current password, throttles wrong guesses,
 * ends every OTHER session and audits `PASSWORD_CHANGED`. Same checklist,
 * blur-validated confirm and stated disabled reason as every other password
 * form, from the rules in `lib/password-reset.ts`.
 *
 * Open state is supplied by the caller, like `SignOutDialog`, because a dialog
 * rendered inside the profile popover would be unmounted by the focus move
 * that opens it.
 */
export function ChangePasswordDialog({
	open,
	onOpenChange,
	email,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	email: string;
}) {
	// A fresh form on every open, so a cancelled attempt leaves nothing typed
	// behind, while the content stays mounted through the close animation.
	const [prevOpen, setPrevOpen] = useState(open);
	const [session, setSession] = useState(0);
	if (open !== prevOpen) {
		setPrevOpen(open);
		if (open) setSession((n) => n + 1);
	}
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<ChangePasswordForm key={session} email={email} onDone={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function ChangePasswordForm({ email, onDone }: { email: string; onDone: () => void }) {
	const [state, formAction, pending] = useActionState(changePassword, EMPTY_ACTION_STATE);
	const [current, setCurrent] = useState("");
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [confirmTouched, setConfirmTouched] = useState(false);
	const rulesId = useId();
	const blockedId = useId();
	const notify = useNotify();
	const reported = useRef(false);

	useEffect(() => {
		if (!state.ok || reported.current) return;
		reported.current = true;
		notify({ title: "Password changed", description: state.message });
		onDone();
	}, [state, notify, onDone]);

	const blocked = current.length === 0 ? "Enter your current password." : submitBlockedReason(password, confirm, email);
	const confirmError = confirmFieldError(password, confirm, confirmTouched) ?? state.fieldErrors?.confirm?.[0] ?? null;

	return (
		<form action={formAction} noValidate aria-busy={pending} className="space-y-5">
			<DialogHeader>
				<DialogTitle>Change password</DialogTitle>
				<DialogDescription>
					Enter your current password, then choose a new one. Any other device signed in to your account will be signed out.
				</DialogDescription>
			</DialogHeader>

			{state.formError && <FormAlert>{state.formError}</FormAlert>}

			<Field label="Current password" htmlFor="current-password" errors={state.fieldErrors?.currentPassword}>
				<PasswordInput
					id="current-password"
					name="currentPassword"
					value={current}
					onChange={setCurrent}
					autoComplete="current-password"
					autoFocus
					required
					invalid={Boolean(state.fieldErrors?.currentPassword)}
					aria-describedby={describedBy("current-password", { error: Boolean(state.fieldErrors?.currentPassword) })}
				/>
			</Field>

			<Field label="New password" htmlFor="new-password" errors={state.fieldErrors?.password}>
				<PasswordInput
					id="new-password"
					name="password"
					value={password}
					onChange={setPassword}
					autoComplete="new-password"
					required
					invalid={Boolean(state.fieldErrors?.password)}
					aria-describedby={rulesId}
				/>
			</Field>

			<PasswordRequirements id={rulesId} password={password} email={email} />

			<Field label="Confirm new password" htmlFor="confirm-new-password" errors={confirmError ? [confirmError] : undefined}>
				<PasswordInput
					id="confirm-new-password"
					name="confirm"
					value={confirm}
					onChange={setConfirm}
					onBlur={() => setConfirmTouched(true)}
					autoComplete="new-password"
					required
					invalid={confirmError !== null}
					aria-describedby={describedBy("confirm-new-password", { error: confirmError !== null })}
				/>
			</Field>

			<p id={blockedId} role="status" aria-live="polite" className="min-h-4 text-xs text-muted-foreground text-pretty">
				{pending ? "" : (blocked ?? "")}
			</p>

			<DialogFooter>
				<DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
				<Button
					type="submit"
					disabled={blocked !== null || pending}
					aria-describedby={blocked ? blockedId : undefined}
				>
					{pending ? "Saving…" : "Change password"}
				</Button>
			</DialogFooter>
		</form>
	);
}
