"use client";

import { ArrowBigUp, ArrowRight, Check, KeyRound, Lock, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { LoadingDots } from "@/components/loading-dots";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NETWORK_ERROR_MESSAGE } from "@/lib/password-reset";
import { signIn } from "@/lib/server/auth/actions";
import type { SignInResult } from "@/lib/types/auth";
import { cn } from "@/lib/utils";

import { SessionNotice } from "./session-notice";

/**
 * 🔴 SIGN-IN FAILURES ARE DELIBERATELY INDISTINGUISHABLE FROM EACH OTHER.
 *
 * Wrong password, no such account, account not yet confirmed, account
 * deactivated — all four produce the SAME sentence. Anything that lets the
 * answers be told apart turns this form into an oracle for "does
 * gm@tanauanwd.gov.ph exist?", which is the first step of a targeted attack on
 * a named government officer, and it is answerable by anyone on the office network.
 *
 * Only failures that say nothing about the account are distinguished: rate
 * limiting and loss of connectivity, both of which are true regardless of what
 * was typed and both of which need a different action from the user.
 *
 * SHORTENED 2026-11-19 (the user's call) so it reads at a glance.
 */
const GENERIC_SIGN_IN_FAILURE =
	"Incorrect username, email or password. Passwords are case-sensitive.";

const SIGN_IN_FAILURES: Record<Exclude<SignInResult, { ok: true }>["reason"], string> = {
	invalid: GENERIC_SIGN_IN_FAILURE,
	rate_limited: "Too many sign-in attempts. Wait 15 minutes, then try again.",
	unavailable: "Sign-in is unavailable right now. Try again shortly; if it continues, tell the administrator.",
};

/**
 * The sign-in fields. Labels sit ABOVE the controls rather than floating
 * inside them: a floating label shrinks to ~11px over the typed text, and the
 * people signing in here are reading a shared office monitor, not a phone held
 * at arm's length. A real `<label>` also stays the accessible name throughout.
 */
const FIELD_INPUT =
	"h-12 rounded-xl bg-background/70 pl-10 transition-[border-color,box-shadow,background-color] duration-(--duration-enter) ease-(--ease-out) hover:border-primary/70 focus-visible:border-primary focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-primary/15 md:h-12 dark:bg-background/40 dark:focus-visible:bg-background/60";

const FIELD_ICON =
	"pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground [&_svg]:size-4.5";

/** The icon itself takes the focus tint, so it works inside PasswordInput's own icon slot too. */
const FIELD_GLYPH =
	"transition-colors duration-(--duration-fast) group-focus-within/field:text-primary";

type Phase = "idle" | "submitting" | "success";

export function SignInForm() {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	// Which fields the current error is about. A credential failure marks both;
	// a missing field marks only itself.
	const [invalid, setInvalid] = useState({ email: false, password: false });
	const [phase, setPhase] = useState<Phase>("idle");
	const [capsLock, setCapsLock] = useState(false);
	const router = useRouter();

	/*
	  "Remember me" is gone (2026-11-20), but browsers that used it still hold
	  the last username under this key, with no control left to clear it.
	*/
	useEffect(() => {
		try {
			localStorage.removeItem("twd-remembered-email");
		} catch {
			// Storage blocked (private window, policy) — nothing was stored then.
		}
	}, []);

	async function handleLogin(event: { preventDefault: () => void }) {
		event.preventDefault();
		if (phase !== "idle") return;
		// An empty field is not a failed sign-in: say what is missing, and do not
		// spend a server round trip (and a throttle slot) on it. This reveals
		// nothing about any account, so it may differ from the credential message.
		if (!email.trim() || !password) {
			setInvalid({ email: !email.trim(), password: !password });
			setError(
				!email.trim() && !password
					? "Enter your username or email and your password."
					: !email.trim()
						? "Enter your username or email."
						: "Enter your password.",
			);
			return;
		}
		setPhase("submitting");
		setError("");
		setInvalid({ email: false, password: false });

		try {
			const formData = new FormData();
			formData.set("email", email);
			formData.set("password", password);
			const result = await signIn(null, formData);

			if (!result.ok) {
				setPhase("idle");
				setInvalid({ email: true, password: true });
				setError(SIGN_IN_FAILURES[result.reason]);
				return;
			}

			/*
			  🔴 The button is deliberately NOT released on success. What follows
			  is a server-rendered navigation the user actually waits on; a button
			  back at "Sign in", enabled, for that wait looked like the click had
			  been ignored and invited a second one. It now says "Signed in"
			  until this page is replaced — success, then the workspace.
			*/
			setPhase("success");
			router.push(result.mustChangePassword ? "/change-password" : "/dashboard");
			router.refresh();
		} catch {
			// `signIn` reports every credential outcome through its return value,
			// so reaching here means the request itself did not complete.
			setPhase("idle");
			setError(NETWORK_ERROR_MESSAGE);
		}
	}

	function trackCapsLock(event: React.KeyboardEvent) {
		// `getModifierState` is undefined on some synthetic/virtual keyboards.
		setCapsLock(event.getModifierState?.("CapsLock") ?? false);
	}

	const busy = phase !== "idle";

	return (
		<>
			{/*
			  Why an existing session ended, when the proxy ended one. Own
			  Suspense boundary because `useSearchParams` opts its subtree out of
			  static rendering.
			*/}
			<Suspense fallback={null}>
				<SessionNotice />
			</Suspense>

			<div className="flex items-start gap-4">
				<span
					aria-hidden="true"
					className="grid size-11 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary"
				>
					<KeyRound className="size-5" />
				</span>
				<div className="min-w-0 space-y-1">
					<h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
						Sign in
					</h2>
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						Use the username or email and the password the District issued to you.
					</p>
				</div>
			</div>

			<form onSubmit={handleLogin} className="mt-8 space-y-5" noValidate>
				{/* FormAlert carries role="alert", so the failure is heard as it appears. */}
				{error && (
					<div key={error} className="animate-in fade-in slide-in-from-top-1 duration-(--duration-enter) ease-out">
						<FormAlert>{error}</FormAlert>
					</div>
				)}

				<Field label="Username or email" htmlFor="email">
					<div className="group/field relative">
						<span aria-hidden="true" className={FIELD_ICON}>
							<UserRound className={FIELD_GLYPH} />
						</span>
						<Input
							id="email"
							name="email"
							type="text"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
							autoComplete="username"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							autoFocus
							required
							readOnly={busy}
							aria-invalid={invalid.email || undefined}
							className={FIELD_INPUT}
						/>
					</div>
				</Field>

				<Field label="Password" htmlFor="password">
					<div
						className="group/field"
						onKeyDown={trackCapsLock}
						onKeyUp={trackCapsLock}
						onBlur={() => setCapsLock(false)}
					>
						<PasswordInput
							id="password"
							value={password}
							onChange={setPassword}
							required
							invalid={invalid.password}
							icon={<Lock aria-hidden="true" className={FIELD_GLYPH} />}
							inputClassName={cn(FIELD_INPUT, "pr-12")}
						/>
						{/*
						  Caps Lock is the commonest cause of "my password stopped
						  working", and the failure message cannot say so (it must not
						  differ by cause). This says it BEFORE the attempt. The live
						  region is always mounted and empty, so it costs no height.
						*/}
						<p aria-live="polite" className="text-xs font-medium text-attention">
							{capsLock && (
								<span className="mt-2 flex items-center gap-1.5 animate-in fade-in duration-(--duration-fast)">
									<ArrowBigUp aria-hidden="true" className="size-4" />
									Caps Lock is on
								</span>
							)}
						</p>
					</div>
				</Field>

				{/*
				  No "Remember me" and no "Forgot password?" (removed 2026-11-20, the
				  user's call). Remember me left the last username on the shared
				  office PC; forgot password sent nothing. Resets are handed over by
				  an administrator, which the note under this form says.
				*/}

				<Button
					type="submit"
					size="lg"
					disabled={busy}
					aria-busy={phase === "submitting"}
					className={cn(
						"signin-submit group/submit h-12 w-full rounded-xl text-[0.9375rem] font-semibold transition-[color,background-color,box-shadow,translate,scale] hover:-translate-y-px",
						// A disabled button normally fades to 50%; while signing in it
						// is busy, not unavailable, and must stay readable.
						busy && "disabled:opacity-100",
						phase === "success" &&
							"bg-status-completed-foreground text-card hover:bg-status-completed-foreground",
					)}
				>
					{phase === "submitting" ? (
						<>
							{/*
							  The dots carry the wait; the words carry the meaning. Under
							  reduced motion the words come back on screen.
							*/}
							<LoadingDots className="motion-reduce:hidden" />
							<span className="sr-only motion-reduce:not-sr-only">Signing in{"…"}</span>
						</>
					) : phase === "success" ? (
						<span className="inline-flex items-center gap-2 animate-in fade-in zoom-in-95 duration-(--duration-enter) ease-out">
							<Check aria-hidden="true" className="size-5" strokeWidth={2.5} />
							Signed in
						</span>
					) : (
						<>
							Sign in
							<ArrowRight
								aria-hidden="true"
								className="size-4.5 transition-transform duration-(--duration-enter) ease-(--ease-out) group-hover/submit:translate-x-0.5"
							/>
						</>
					)}
				</Button>

				<p role="status" className="sr-only">
					{phase === "success" ? "Signed in. Opening your workspace." : ""}
				</p>
			</form>

			<div className="mt-8 flex gap-3 border-t border-border pt-6">
				<Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
				<p className="text-xs leading-relaxed text-muted-foreground text-pretty">
					Accounts and password resets are handled by a Tanauan Water District
					administrator. There are no shared logins — every action is recorded
					against the person who took it.
				</p>
			</div>
		</>
	);
}
