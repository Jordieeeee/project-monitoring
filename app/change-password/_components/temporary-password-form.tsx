"use client";

import { useActionState, useId, useState } from "react";

import { Field, describedBy } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import { PasswordRequirements } from "@/components/password-requirements";
import { Button } from "@/components/ui/button";
import { confirmFieldError, submitBlockedReason } from "@/lib/password-reset";
import { replaceTemporaryPassword, signOut } from "@/lib/server/auth/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

/**
 * Replaces an administrator-chosen password. Same checklist, blur-validated
 * confirm and stated disabled reason as every other password form, from the
 * same rules in `lib/password-reset.ts`. On success the action redirects.
 */
export function TemporaryPasswordForm({ email }: { email: string }) {
	const [state, formAction, pending] = useActionState(replaceTemporaryPassword, EMPTY_ACTION_STATE);
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [confirmTouched, setConfirmTouched] = useState(false);
	const rulesId = useId();
	const blockedId = useId();

	const blocked = submitBlockedReason(password, confirm, email);
	const confirmError = confirmFieldError(password, confirm, confirmTouched) ?? state.fieldErrors?.confirm?.[0] ?? null;

	return (
		<div className="space-y-5">
			<form action={formAction} className="space-y-5" noValidate>
				{state.formError && <FormAlert>{state.formError}</FormAlert>}

				<Field label="New password" htmlFor="new-password" errors={state.fieldErrors?.password}>
					<PasswordInput
						id="new-password"
						name="password"
						value={password}
						onChange={setPassword}
						autoComplete="new-password"
						autoFocus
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

				<div className="space-y-2">
					<Button
						type="submit"
						size="lg"
						className="press h-12 w-full"
						disabled={blocked !== null || pending}
						aria-busy={pending}
						aria-describedby={blocked ? blockedId : undefined}
					>
						{pending ? "Saving…" : "Save and continue"}
					</Button>
					<p id={blockedId} role="status" aria-live="polite" className="min-h-5 text-xs text-muted-foreground text-pretty">
						{pending ? "" : (blocked ?? "")}
					</p>
				</div>
			</form>
			<form action={signOut} className="border-t pt-4">
				<Button type="submit" variant="ghost" size="sm" className="-ml-2">Sign out instead</Button>
			</form>
		</div>
	);
}
