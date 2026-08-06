"use client";

import { CheckCircle2, Clock } from "lucide-react";
import Link from "next/link";
import { useReducer, useRef, useState } from "react";

import { AuthPanel } from "@/components/auth-screen";
import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestPasswordReset } from "@/lib/server/auth/actions";
import {
	INITIAL_REQUEST_STATE,
	NETWORK_ERROR_MESSAGE,
	RESET_COPY,
	requestReducer,
} from "@/lib/password-reset";

/**
 * Step one: ask for a link.
 *
 * 🔴 THE ONE THING THIS SCREEN MUST NEVER DO is behave differently for an
 * address that has an account and one that does not. Everything visible here
 * is the same in both cases — the copy, the panel, the timing (held to a floor
 * server-side), and the absence of any field-level "no such account". The
 * server action carries that invariant; this component's job is not to
 * reintroduce it. In particular: DO NOT add an "is this address registered"
 * check, an availability indicator, or a different message for an address that
 * fails a format test. The browser's own `type="email"` handles the honest
 * typo before submit, and anything past that point is answered identically.
 *
 * STATE IS A DISCRIMINATED UNION, NOT A BAG OF BOOLEANS. With `loading`,
 * `sent`, `rateLimited` and `error` as four independent flags there are
 * sixteen combinations and twelve are nonsense — "sending and already sent",
 * "rate limited and succeeded". `requestReducer` has five states and no way to
 * express any of those, so the impossible renders are not merely avoided, they
 * are unrepresentable.
 *
 * 🔴 `submitted` IS TERMINAL, so the form is REPLACED rather than left under a
 * banner. That is what stops the success state being a send button someone can
 * lean on: this form mails a government officer's inbox, and a confirmation
 * that leaves the trigger live is a mail relay with extra steps. Someone who
 * genuinely needs a second link reloads.
 */
export function RequestForm() {
	const [state, dispatch] = useReducer(requestReducer, INITIAL_REQUEST_STATE);
	const [email, setEmail] = useState("");
	const inputRef = useRef<HTMLInputElement>(null);

	async function handleSubmit(event: React.FormEvent) {
		event.preventDefault();
		if (state.status !== "idle") return;

		dispatch({ type: "submit" });

		const formData = new FormData();
		formData.set("email", email);

		try {
			const result = await requestPasswordReset(null, formData);
			switch (result.outcome) {
				case "sent":
					dispatch({ type: "sent" });
					break;
				case "rate_limited":
					dispatch({ type: "rate_limited" });
					break;
				case "network_error":
					dispatch({ type: "network_error" });
					break;
			}
		} catch {
			// A server action that throws is a transport failure by the time it
			// reaches here — the action itself returns its outcomes. Reported as
			// the network case, which says nothing about the account.
			dispatch({ type: "network_error" });
		}
	}

	function retry() {
		dispatch({ type: "retry" });
		// The address the user typed is deliberately still in `email`; only the
		// failure banner is cleared. Focus returns to the field they are about
		// to use rather than to the top of the document.
		requestAnimationFrame(() => inputRef.current?.focus());
	}

	if (state.status === "submitted") {
		return (
			<AuthPanel
				icon={
					<CheckCircle2
						aria-hidden="true"
						className="size-6 text-status-completed-foreground"
					/>
				}
			>
				<h2 className="text-base font-semibold tracking-tight">
					Check your email
				</h2>
				<p className="mt-2 text-sm leading-relaxed text-muted-foreground text-pretty">
					{RESET_COPY.requestSuccess}
				</p>
				<p className="mt-4 text-sm leading-relaxed text-muted-foreground text-pretty">
					If nothing arrives, check the spam folder before requesting another
					link. Only the newest link will work.
				</p>
				<div className="mt-6">
					<Link
						href="/login"
						className="press inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					>
						Return to sign in
					</Link>
				</div>
			</AuthPanel>
		);
	}

	const busy = state.status === "submitting";

	return (
		<form onSubmit={handleSubmit} className="space-y-5" noValidate>
			{/*
			  Both failures render above the field, with `role="alert"` from
			  FormAlert, so they are announced the moment the button re-enables
			  and nothing else on screen has changed. Neither says anything about
			  whether the address has an account — one is about this device's
			  request rate, the other about the connection.
			*/}
			{state.status === "rate_limited" && (
				<FormAlert>
					{RESET_COPY.rateLimited}{" "}
					<button
						type="button"
						onClick={retry}
						className="press font-medium underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					>
						Try again
					</button>
				</FormAlert>
			)}

			{state.status === "network_error" && (
				<FormAlert>
					{NETWORK_ERROR_MESSAGE}{" "}
					<button
						type="button"
						onClick={retry}
						className="press font-medium underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
					>
						Try again
					</button>
				</FormAlert>
			)}

			<Field label="Email address" htmlFor="reset-email">
				<Input
					ref={inputRef}
					id="reset-email"
					name="email"
					type="email"
					value={email}
					onChange={(event) => setEmail(event.target.value)}
					autoComplete="username"
					autoCapitalize="none"
					autoCorrect="off"
					spellCheck={false}
					inputMode="email"
					autoFocus
					required
					disabled={busy}
					className="h-11"
				/>
			</Field>

			<Button
				type="submit"
				size="lg"
				disabled={busy}
				aria-busy={busy}
				className="h-12 w-full"
			>
				{busy ? "Sending…" : RESET_COPY.requestSubmit}
			</Button>

			<p className="flex items-start gap-2 text-xs leading-normal text-muted-foreground text-pretty">
				<Clock aria-hidden="true" className="mt-px size-3.5 shrink-0" />
				<span>
					The link works once and expires 60 minutes after it is sent.
				</span>
			</p>

			<p className="border-t pt-5 text-sm">
				<Link
					href="/login"
					className="press font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
				>
					Return to sign in
				</Link>
			</p>
		</form>
	);
}
