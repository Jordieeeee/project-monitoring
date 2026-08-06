"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useReducer, useState } from "react";

import { AuthPanel } from "@/components/auth-screen";
import { Field, describedBy } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { PasswordInput } from "@/components/password-input";
import { PasswordRequirements } from "@/components/password-requirements";
import { Button } from "@/components/ui/button";
import {
	completePasswordSetup,
	confirmAccessLink,
} from "@/lib/server/auth/actions";
import {
	canSubmitNewPassword,
	confirmFieldError,
	deadLinkDetail,
	FLOW_DETAIL,
	NETWORK_ERROR_MESSAGE,
	RESET_COPY,
	resetReducer,
	resetShowsContinuePanel,
	submitBlockedReason,
	type PasswordFlow,
	type ResetState,
} from "@/lib/password-reset";

/**
 * Steps two and three of an emailed password link, on one route: redeem the
 * link, then set the password. Serves BOTH `/reset-password` (a forgotten
 * password) and `/set-password` (an invitation being claimed) — the two differ
 * in the words in `FLOW_DETAIL`, in which OTP type is verified, and in whether
 * a dead link offers a self-service way out. Nothing else about them differs,
 * which is why there is one component and not two.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 THERE IS NO `useEffect` IN THIS FILE, AND THERE MUST NEVER BE ONE THAT
 *    TOUCHES AUTH. THIS IS THE WHOLE FEATURE.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * TWD is a government water district. Its mail almost certainly passes through
 * Microsoft 365 Safe Links or the Google Workspace equivalent, and those
 * scanners issue a GET against every URL in an inbound message the moment it
 * arrives — before the recipient has seen it, from a datacentre, with no
 * human involved. A Supabase recovery or invite token is single-use.
 *
 * So the obvious implementation — exchange the token in an effect on mount —
 * hands the token to the SCANNER. The General Manager clicks his own link
 * thirty seconds later and is told, accurately and uselessly, that it has
 * already been used. This does not reproduce on a developer's machine, it does
 * not reproduce on a personal Gmail account, and it fails 100% of the time in
 * the environment this system actually ships into.
 *
 * 🔴 IT IS WORSE FOR AN INVITE THAN FOR A RESET, which is why this component
 * now carries both. A burnt reset link inconveniences someone who already has
 * an account and can ask for another one himself. A burnt INVITE link locks a
 * newly-appointed officer out of the system entirely, with no self-service
 * path back — the only remedy is an administrator noticing and resending.
 *
 * The fix is this component's shape: the initial state comes from
 * `initialResetState()`, which is pure and reads only the URL; the exchange is
 * reachable only from the `onClick` below. A scanner following the link
 * renders HTML, presses nothing, and burns nothing. `resetReducer` accepts
 * `confirm` only from `awaiting_confirmation`, so an impatient double-click
 * cannot spend the token twice either.
 *
 * ── WHY THE STATE IS A UNION ──────────────────────────────────────────────
 * Eight states, one of which carries a message. As booleans this would be
 * `exchanging`, `ready`, `submitting`, `expired`, `used`, `error`, `done` —
 * seven flags, 128 combinations, and roughly 120 of them nonsense ("expired
 * and ready", "submitting a form that is not shown"). The reducer makes those
 * unrepresentable rather than merely unrendered, which is the difference
 * between a screen that happens not to break and one that cannot.
 *
 * ── WHAT IS NOT CLEARED ───────────────────────────────────────────────────
 * A failed submit returns to a state that still renders the form, with both
 * typed values intact. Clearing a password field on a validation failure is
 * the single most common cruelty in this kind of form: the user is told their
 * password was wrong in some way and simultaneously robbed of the evidence.
 */
export function PasswordLinkFlow({
	flow,
	initialState,
}: {
	flow: PasswordFlow;
	initialState: ResetState;
}) {
	const [state, dispatch] = useReducer(resetReducer, initialState);
	const router = useRouter();
	const copy = FLOW_DETAIL[flow];

	/** The address the exchange verified. Drives the "not your email" rule. */
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	/** Confirm validates on BLUR, not per keystroke — see below. */
	const [confirmTouched, setConfirmTouched] = useState(false);

	const rulesId = useId();
	const blockedId = useId();

	async function handleContinue() {
		// Guarded by the reducer as well; this stops the network call being made
		// at all from a state that would discard its result.
		if (
			state.status !== "awaiting_confirmation" &&
			!(state.status === "error" && state.retry === "confirm")
		) {
			return;
		}
		dispatch({ type: "confirm" });

		try {
			// The token is read from the URL at press time rather than held in
			// state, so it is never carried anywhere it could be re-sent.
			const params = new URLSearchParams(window.location.search);
			const tokenHash = params.get("token_hash") ?? "";
			const result = await confirmAccessLink(tokenHash, flow);

			switch (result.outcome) {
				case "ready":
					setEmail(result.email);
					dispatch({ type: "exchanged" });
					/*
					  The token is spent. Removing it from the address bar means a
					  reload does not re-attempt a dead exchange, and the browser's
					  history and any referrer stop carrying a credential. Replace
					  rather than push, so Back does not return to a used link.
					*/
					window.history.replaceState(null, "", copy.path);
					break;
				case "expired":
					dispatch({ type: "expired" });
					break;
				case "already_used":
					dispatch({ type: "already_used" });
					break;
				case "failed":
					dispatch({ type: "failed", message: result.message });
					break;
			}
		} catch {
			dispatch({ type: "failed", message: NETWORK_ERROR_MESSAGE });
		}
	}

	async function handleSubmit(event: React.FormEvent) {
		event.preventDefault();
		// `ready` OR a recoverable update failure — after a rejected password the
		// form is still on screen with the typed values in it, and the next thing
		// the user does is fix it and press again.
		if (
			state.status !== "ready" &&
			!(state.status === "error" && state.retry === "submit")
		) {
			return;
		}
		if (!canSubmitNewPassword(password, confirm, email)) return;

		dispatch({ type: "submit" });

		const formData = new FormData();
		formData.set("password", password);
		formData.set("confirm", confirm);

		try {
			/*
			  No flow argument. The action reads it from the `httpOnly` cookie the
			  exchange wrote, so what completing this form DOES is decided by the
			  token GoTrue accepted rather than by anything this browser can say.
			*/
			const result = await completePasswordSetup(null, formData);
			switch (result.outcome) {
				case "updated":
					dispatch({ type: "updated" });
					// The confirmation is its own route so it survives the global
					// sign-out that has just happened — there is no session left to
					// render a private screen with.
					router.replace(`${copy.path}/done`);
					break;
				case "expired":
					dispatch({ type: "expired" });
					break;
				case "failed":
					dispatch({ type: "failed", message: result.message });
					break;
			}
		} catch {
			dispatch({ type: "failed", message: NETWORK_ERROR_MESSAGE });
		}
	}

	/* ── Dead link ──────────────────────────────────────────────────────── */

	if (state.status === "expired" || state.status === "already_used") {
		return (
			<AuthPanel
				tone="warning"
				icon={
					<AlertTriangle
						aria-hidden="true"
						className="size-6 text-status-returned-foreground"
					/>
				}
			>
				<h2 className="text-base font-semibold tracking-tight">
					{RESET_COPY.expired}
				</h2>
				<p className="mt-2 text-sm leading-relaxed text-muted-foreground text-pretty">
					{deadLinkDetail(state, flow)}
				</p>

				{/*
				  🔴 AN INVITE HAS NO SELF-SERVICE WAY OUT, AND THE SCREEN SAYS SO
				  INSTEAD OF OFFERING ONE. `/forgot-password` would return its
				  reassuring "a link has been sent" panel and send nothing at all
				  for an account still awaiting activation — the worst possible
				  answer, because it stops the person asking anyone for help. So
				  the invite flow renders a sentence naming the only real remedy.
				*/}
				{copy.deadLinkAdvice && (
					<p className="mt-3 text-sm leading-relaxed text-muted-foreground text-pretty">
						{copy.deadLinkAdvice}
					</p>
				)}

				{/*
				  Stacked below `sm` at full 48px height, side by side above it.
				  When there is a recovery action it leads, because it is what
				  actually recovers the account; signing in is only useful to
				  someone who has remembered the password after all.
				*/}
				<div className="mt-6 flex flex-col gap-3 sm:flex-row">
					{copy.deadLinkAction && (
						<LinkButton
							href={copy.deadLinkAction.href}
							size="lg"
							className="press h-12 w-full sm:w-auto"
						>
							{copy.deadLinkAction.label}
						</LinkButton>
					)}
					<LinkButton
						href="/login"
						variant={copy.deadLinkAction ? "outline" : "default"}
						size="lg"
						className="press h-12 w-full sm:w-auto"
					>
						Return to sign in
					</LinkButton>
				</div>
			</AuthPanel>
		);
	}

	/* ── Pre-exchange: the Safe Links airlock ───────────────────────────── */

	if (resetShowsContinuePanel(state)) {
		const exchanging = state.status === "exchanging";
		return (
			<div className="space-y-5">
				{/*
				  🔴 A TRANSPORT FAILURE DURING THE EXCHANGE COMES BACK HERE, not
				  to the password form. No session was established, so a password
				  form would be a form that cannot submit — the reader needs the
				  Continue button again, and the link is still unspent because a
				  failed exchange consumed nothing.
				*/}
				{state.status === "error" && <FormAlert>{state.message}</FormAlert>}

				<AuthPanel
					icon={
						<ShieldCheck aria-hidden="true" className="size-6 text-primary" />
					}
				>
					<h2 className="text-base font-semibold tracking-tight">
						{copy.confirmHeading}
					</h2>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground text-pretty">
						{copy.confirmBody}
					</p>
					<Button
						type="button"
						size="lg"
						onClick={handleContinue}
						disabled={exchanging}
						aria-busy={exchanging}
						className="press mt-6 h-12 w-full"
					>
						{/*
						  A word, not a decorative spinner. Someone waiting on an
						  auth round trip wants to know it is working, not be
						  entertained, and a plain label change is legible to a
						  screen reader as well — which an animated SVG is not.
						*/}
						{exchanging
							? "Checking the link…"
							: state.status === "error"
								? "Try again"
								: copy.confirmButton}
					</Button>
				</AuthPanel>
			</div>
		);
	}

	/* ── The new-password form ──────────────────────────────────────────── */

	const submitting = state.status === "submitting";
	const blocked = submitBlockedReason(password, confirm, email);
	const confirmError = confirmFieldError(password, confirm, confirmTouched);

	return (
		<form onSubmit={handleSubmit} className="space-y-6" noValidate>
			{state.status === "error" && <FormAlert>{state.message}</FormAlert>}

			<div>
				<h2 className="text-base font-semibold tracking-tight">
					{copy.formHeading}
				</h2>
				{email && (
					<p className="mt-1 text-sm text-muted-foreground text-pretty">
						For <span className="font-medium text-foreground">{email}</span>
					</p>
				)}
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

			<PasswordRequirements id={rulesId} password={password} email={email} />

			{/*
			  🔴 CONFIRM VALIDATES ON BLUR, NOT PER KEYSTROKE. Checking as the
			  user types means the field is "wrong" for the entire time it is
			  being filled — the error appears on character one and stays until
			  the last, which trains people to ignore it. `onBlur` marks the
			  field touched; until then `confirmFieldError` returns null.

			  The SUBMIT BUTTON is not blur-gated, though: it is disabled from the
			  first mismatched keystroke, because a form that lets you press a
			  button it is going to reject is worse than one that explains why it
			  is waiting.
			*/}
			<Field
				label="Confirm new password"
				htmlFor="confirm-password"
				errors={confirmError ? [confirmError] : undefined}
			>
				<PasswordInput
					id="confirm-password"
					name="confirm"
					value={confirm}
					onChange={setConfirm}
					onBlur={() => setConfirmTouched(true)}
					autoComplete="new-password"
					required
					invalid={confirmError !== null}
					aria-describedby={describedBy("confirm-password", {
						error: confirmError !== null,
					})}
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
					{submitting ? "Updating…" : copy.submitLabel}
				</Button>

				{/*
				  🔴 THE DISABLED STATE SAYS WHY. A greyed-out button with no
				  explanation is the commonest way a form dead-ends: the user can
				  see it will not work and cannot see what to change. This line
				  names the one thing standing in the way, is wired to the button
				  through `aria-describedby`, and is a live region so the reason
				  is announced as it changes rather than only on the next tab stop.
				*/}
				<p
					id={blockedId}
					role="status"
					aria-live="polite"
					className="min-h-5 text-xs text-muted-foreground text-pretty"
				>
					{submitting ? "" : (blocked ?? "")}
				</p>
			</div>

			<p className="border-t pt-5 text-xs leading-relaxed text-muted-foreground text-pretty">
				{copy.sessionNote}
			</p>
		</form>
	);
}
