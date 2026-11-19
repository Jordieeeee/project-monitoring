"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useReducer, useState } from "react";

import { AuthPanel } from "@/components/auth-screen";
import { Field, describedBy } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import { PasswordRequirements } from "@/components/password-requirements";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	canSubmitNewPassword,
	codeFlowReducer,
	codeFlowShowsPasswordForm,
	confirmFieldError,
	FLOW_DETAIL,
	INITIAL_CODE_FLOW_STATE,
	NETWORK_ERROR_MESSAGE,
	RESET_COPY,
	submitBlockedReason,
	type PasswordFlow,
} from "@/lib/password-reset";
import { checkAccountCode, completeAccountSetup } from "@/lib/server/auth/actions";

/**
 * Setting a password with a one-time code. Serves both `/set-password` (a new
 * account's setup code) and `/reset-password` (a reset code); they differ only
 * in the words in `FLOW_DETAIL` and in which kind of code the server accepts.
 *
 * Two steps on one route: enter the code, which is looked up and shows whose
 * account it is; then choose the password, which consumes the code. Nothing
 * happens on page load, and a code in the URL (`?code=`) only pre-fills the
 * field.
 *
 * ── WHAT IS NOT CLEARED ───────────────────────────────────────────────────
 * A refused password leaves both typed values in place with the reason above
 * them. Clearing a password field on a validation failure tells the user their
 * password was wrong and takes away the evidence in the same moment.
 */
export function AccountCodeFlow({ flow, initialCode }: { flow: PasswordFlow; initialCode: string }) {
	const [state, dispatch] = useReducer(codeFlowReducer, INITIAL_CODE_FLOW_STATE);
	const router = useRouter();
	const copy = FLOW_DETAIL[flow];

	const [code, setCode] = useState(initialCode);
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	/** Confirm validates on BLUR, not per keystroke. */
	const [confirmTouched, setConfirmTouched] = useState(false);

	const codeId = useId();
	const rulesId = useId();
	const blockedId = useId();

	async function handleCheck(event: React.FormEvent) {
		event.preventDefault();
		if (state.status !== "entering" || code.trim() === "") return;
		dispatch({ type: "check" });
		try {
			const result = await checkAccountCode(code, flow);
			if (result.outcome === "ready") {
				dispatch({ type: "checked", account: { name: result.name, email: result.email } });
				// The code no longer needs to sit in the address bar or the history.
				window.history.replaceState(null, "", copy.path);
			} else {
				dispatch({ type: "rejected", message: result.outcome === "rate_limited" ? RESET_COPY.rateLimited : RESET_COPY.invalidCode });
			}
		} catch {
			dispatch({ type: "rejected", message: NETWORK_ERROR_MESSAGE });
		}
	}

	async function handleSubmit(event: React.FormEvent) {
		event.preventDefault();
		if (state.status !== "ready" && state.status !== "error") return;
		if (!canSubmitNewPassword(password, confirm, state.account.email)) return;
		dispatch({ type: "submit" });

		const formData = new FormData();
		formData.set("flow", flow);
		formData.set("code", code);
		formData.set("password", password);
		formData.set("confirm", confirm);
		try {
			const result = await completeAccountSetup(null, formData);
			switch (result.outcome) {
				case "updated":
					dispatch({ type: "updated" });
					// Its own route: the account has just been signed out everywhere.
					router.replace(`${copy.path}/done`);
					break;
				case "invalid":
					dispatch({ type: "rejected", message: RESET_COPY.invalidCode });
					break;
				case "failed":
					dispatch({ type: "failed", message: result.message });
					break;
			}
		} catch {
			dispatch({ type: "failed", message: NETWORK_ERROR_MESSAGE });
		}
	}

	/* ── Step 1: the code ────────────────────────────────────────────────── */

	if (state.status === "success") return null;

	if (!codeFlowShowsPasswordForm(state)) {
		const checking = state.status === "checking";
		const message = state.status === "entering" ? state.message : undefined;
		return (
			<form onSubmit={handleCheck} className="space-y-5" noValidate>
				{message && <FormAlert>{message}</FormAlert>}
				<AuthPanel icon={<KeyRound aria-hidden="true" className="size-6 text-primary" />}>
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">{copy.codeIntro}</p>
					<div className="mt-5">
						<Field label={flow === "invite" ? "Setup code" : "Reset code"} htmlFor={codeId}>
							<Input
								id={codeId}
								name="code"
								value={code}
								onChange={(event) => setCode(event.target.value)}
								autoComplete="one-time-code"
								autoCapitalize="characters"
								autoCorrect="off"
								spellCheck={false}
								placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
								className="num h-12 text-center text-base tracking-wider"
								required
								autoFocus
								aria-invalid={Boolean(message) || undefined}
							/>
						</Field>
					</div>
					<Button
						type="submit"
						size="lg"
						disabled={checking || code.trim() === ""}
						aria-busy={checking}
						className="press mt-6 h-12 w-full"
					>
						{checking ? "Checking the code…" : "Continue"}
					</Button>
				</AuthPanel>
			</form>
		);
	}

	/* ── Step 2: the password ────────────────────────────────────────────── */

	const submitting = state.status === "submitting";
	const blocked = submitBlockedReason(password, confirm, state.account.email);
	const confirmError = confirmFieldError(password, confirm, confirmTouched);

	return (
		<form onSubmit={handleSubmit} className="space-y-6" noValidate>
			{state.status === "error" && <FormAlert>{state.message}</FormAlert>}

			<div>
				<h2 className="text-base font-semibold tracking-tight">{copy.formHeading}</h2>
				<p className="mt-1 text-sm text-muted-foreground text-pretty">
					For <span className="font-medium text-foreground">{state.account.name}</span> ·{" "}
					<span className="break-words">{state.account.email}</span>
				</p>
			</div>

			<Field label="New password" htmlFor="new-password">
				<PasswordInput
					id="new-password"
					name="password"
					value={password}
					onChange={setPassword}
					autoComplete="new-password"
					required
					autoFocus
					aria-describedby={rulesId}
				/>
			</Field>

			<PasswordRequirements id={rulesId} password={password} email={state.account.email} />

			<Field label="Confirm new password" htmlFor="confirm-password" errors={confirmError ? [confirmError] : undefined}>
				<PasswordInput
					id="confirm-password"
					name="confirm"
					value={confirm}
					onChange={setConfirm}
					onBlur={() => setConfirmTouched(true)}
					autoComplete="new-password"
					required
					invalid={confirmError !== null}
					aria-describedby={describedBy("confirm-password", { error: confirmError !== null })}
				/>
			</Field>

			<div className="space-y-2">
				<Button
					type="submit"
					size="lg"
					disabled={blocked !== null || submitting}
					aria-busy={submitting}
					aria-describedby={blocked ? blockedId : undefined}
					className="press h-12 w-full"
				>
					{submitting ? "Saving…" : copy.submitLabel}
				</Button>
				{/* The disabled state says why, as a live region wired to the button. */}
				<p id={blockedId} role="status" aria-live="polite" className="min-h-5 text-xs text-muted-foreground text-pretty">
					{submitting ? "" : (blocked ?? "")}
				</p>
			</div>

			<div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
				<p className="text-xs leading-relaxed text-muted-foreground text-pretty">{copy.sessionNote}</p>
				<Button type="button" variant="ghost" size="sm" disabled={submitting} onClick={() => dispatch({ type: "change_code" })}>
					Use a different code
				</Button>
			</div>
		</form>
	);
}
