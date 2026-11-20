"use client";

import { Lock, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { Suspense, useEffect, useState } from "react";

import { TwdSeal } from "@/components/brand";
import { Field } from "@/components/field";
import { LoadingDots } from "@/components/loading-dots";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import {
	clearRememberedEmail,
	readRememberedEmail,
	writeRememberedEmail,
} from "@/lib/remembered-email";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NETWORK_ERROR_MESSAGE, RESET_COPY } from "@/lib/password-reset";
import { signIn } from "@/lib/server/auth/actions";
import type { SignInResult } from "@/lib/types/auth";
import { cn } from "@/lib/utils";

import { GeometricPattern } from "./_components/geometric-pattern";
import { SessionNotice } from "./_components/session-notice";

/**
 * 🔴 SIGN-IN FAILURES ARE DELIBERATELY INDISTINGUISHABLE FROM EACH OTHER.
 *
 * Wrong password, no such account, account not yet confirmed, account
 * deactivated — all four produce the SAME sentence. Anything that lets the
 * answers be told apart turns this form into an oracle for "does
 * gm@tanauanwd.gov.ph exist?", which is the first step of a targeted attack on
 * a named government officer, and it is answerable by anyone on the office network.
 *
 * An earlier revision of this file mapped "Email not confirmed" to its own
 * message and so leaked exactly that. It does not any more, and it must not
 * again — a friendlier error here is not worth the enumeration.
 *
 * Only failures that say nothing about the account are distinguished: rate
 * limiting and loss of connectivity, both of which are true regardless of what
 * was typed and both of which need a different action from the user.
 */
/*
  TIGHTENED WHEN RECOVERY SHIPPED. This used to end "ask a Tanauan Water
  District administrator to reset your account", which was the honest remedy
  when there was no other one. There is now a "Forgot password?" link a few
  pixels above this message, so the old sentence sent people out of the product
  and into a phone call to solve something the screen can solve — and it read
  redundantly beside the standing note that accounts are admin-issued, which is
  about how an account is CREATED, not about how a password is recovered. Those
  are two different sentences and only one of them needed to change.

  The enumeration property is unaffected: it is still ONE sentence for all four
  failure causes, and it still names no account state.

  SHORTENED 2026-11-19 (the user's call): the "Forgot password?" pointer was
  dropped from the message because the link sits directly above it on the
  password label's row, and the three-line alert was too long to read at a
  glance. Still one message for every credential failure.
*/
const GENERIC_SIGN_IN_FAILURE =
	"Incorrect username, email or password. Passwords are case-sensitive.";

const SIGN_IN_FAILURES: Record<Exclude<SignInResult, { ok: true }>["reason"], string> = {
	invalid: GENERIC_SIGN_IN_FAILURE,
	rate_limited: "Too many sign-in attempts. Wait 15 minutes, then try again.",
	unavailable: "Sign-in is unavailable right now. Try again shortly; if it continues, tell the administrator.",
};

const EmailInput = React.forwardRef<HTMLInputElement, React.ComponentProps<typeof Input>>(
	({ className, ...props }, ref) => (
		<div className="relative">
			<div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground [&_svg]:size-4.5">
				<UserRound aria-hidden="true" />
			</div>
			<Input ref={ref} className={cn("h-11 pl-10", className)} {...props} />
		</div>
	),
);
EmailInput.displayName = "EmailInput";

/**
 * The first screen anyone sees, and the only one outside the app shell.
 *
 * It is a real `<form>`: the previous version wired the button's onClick
 * directly, so pressing Enter in the password field did nothing — the single
 * most common way anyone signs in. Labels are real `<label>` elements rather
 * than placeholders, which vanish the moment a character is typed and take the
 * field's meaning with them.
 *
 * BRANDING. The District's seal and name identify the system, above one line
 * saying what it is for. An SLW engineer signing in for the first time, or an
 * auditor following a link, has to be able to tell whose system this is and
 * what it holds before they type anything. SLW is named in that sentence as
 * the monitored party — in words, not as a second logo.
 *
 * Split-screen with geometric wireframe overlays, the shared TWD card surface
 * on the left and page background on the right. All auth
 * logic, error handling, and accessibility decisions are preserved exactly.
 */
export default function LoginPage() {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [remember, setRemember] = useState(false);
	const [error, setError] = useState("");
	// Which fields the current error is about. A credential failure marks both;
	// a missing field marks only itself.
	const [invalid, setInvalid] = useState({ email: false, password: false });
	const [loading, setLoading] = useState(false);
	const router = useRouter();

	/*
	  Restore the remembered address AFTER mount, never during render: the
	  server cannot know what this browser stored, and reading storage in the
	  render pass would make the markup disagree with itself at hydration. The
	  field is briefly empty, which is honest — it is empty until we know.
	*/
	useEffect(() => {
		const stored = readRememberedEmail();
		if (stored !== "") {
			setEmail(stored);
			setRemember(true);
		}
	}, []);

	/*
	  Unticking erases immediately rather than at the next sign-in. Someone who
	  unticks the box on a shared District workstation is asking for the address
	  to be gone NOW, and making them sign in successfully first to get that
	  would be the wrong reading of the request.
	*/
	function handleRememberChange(next: boolean) {
		setRemember(next);
		if (!next) clearRememberedEmail();
	}

	async function handleLogin(event: { preventDefault: () => void }) {
		event.preventDefault();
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
		setLoading(true);
		setError("");
		setInvalid({ email: false, password: false });

		try {
			const formData = new FormData();
			formData.set("email", email);
			formData.set("password", password);
			const result = await signIn(null, formData);

			if (!result.ok) {
				// Only the FAILURE path releases the button. The user is staying on
				// this screen, and the error message below is now the feedback.
				setLoading(false);
				setInvalid({ email: true, password: true });
				setError(SIGN_IN_FAILURES[result.reason]);
				return;
			}

			/*
			  🔴 `loading` is deliberately NOT cleared here.

			  Authenticating is the fast half. What follows is a navigation to
			  /dashboard, which renders on the server and runs its portfolio
			  queries before it can paint — and that is the part the user actually
			  waits on. Releasing the button at this line put it back to "Sign in",
			  enabled, for the whole of that wait: the screen looked like the click
			  had been ignored, and a second click was not only possible but
			  invited. Holding the pending state until this page is replaced makes
			  the button tell the truth for the entire operation, and closes the
			  double-submit window at the same time.

			  There is no state to restore afterwards — a successful sign-in
			  unmounts this component.
			*/
			/*
			  Written here and not on submit: an address that failed to sign in is
			  not one worth offering back tomorrow. Only ever the address — the
			  password is never stored, by this or anything else.
			*/
			if (remember) writeRememberedEmail(email);

			router.push(result.mustChangePassword ? "/change-password" : "/dashboard");
			router.refresh();
		} catch {
			// `signIn` reports every credential outcome through its return value,
			// so reaching here means the request itself did not complete. The
			// button must still be released, or the form is dead until reload.
			setLoading(false);
			setError(NETWORK_ERROR_MESSAGE);
		}
	}

	return (
		/*
		  SPLIT-SCREEN AT `md`, STACKED BELOW IT.

		  Left: the institution on the shared card surface, with the geometric
		  wireframe overlay. Right: the form on the shared page background with a
		  floating card — legibility of the fields someone actually has to fill
		  beats visual interest.

		  Below `md` the institution panel becomes a compact strip above the form rather
		  than disappearing: an auditor opening this on a phone still has to be
		  able to tell whose system it is before typing anything. `min-h-dvh`
		  rather than `min-h-screen` because `vh` on mobile Safari is the
		  *largest* viewport, which pushes the sign-in button under the URL bar.
		*/
		<div className="flex min-h-dvh flex-col md:flex-row">
			{/* ── Left Panel — Institution ───────────────────────────────── */}
			<aside
				className="relative flex flex-col justify-between gap-8 overflow-hidden border-b border-border bg-card px-6 pt-8 pb-8 text-card-foreground px-safe sm:px-10 md:w-1/2 md:border-r md:border-b-0 md:px-12 md:py-14"
			>
				<GeometricPattern variant="light" idPrefix="institution-light" className="dark:hidden" />
				<GeometricPattern variant="dark" idPrefix="institution-dark" className="hidden dark:block" />

				{/* Branding */}
				<div className="relative z-10 flex items-center gap-4">
					<TwdSeal size={56} priority className="md:hidden" />
					<TwdSeal size={72} priority className="hidden md:block" />
					<div className="min-w-0 leading-tight">
						<div className="text-base font-bold tracking-tight text-foreground text-balance md:text-lg">
							Tanauan Water District
						</div>
						<div className="text-sm text-muted-foreground">
							Batangas, Philippines
						</div>
					</div>
				</div>

				{/* Main copy — hidden on mobile to keep the strip compact */}
				<div className="relative z-10 hidden max-w-md md:block">
					<p className="text-[0.6875rem] font-medium uppercase leading-4 tracking-[0.07em] text-primary">
						Project Monitoring
					</p>
					<p className="mt-3 text-lg font-semibold leading-relaxed text-foreground text-balance">
						The District&rsquo;s record of the water infrastructure works
						managed by Tanauan Water District.
					</p>
					<p className="mt-4 text-sm leading-relaxed text-muted-foreground text-pretty">
						Every project and its contracts, plans, reports and site
						photos, in one place. Each upload, edit and decision is
						recorded permanently against the person who made it.
					</p>
				</div>

				<div className="relative z-10 hidden md:block">
					<span className="inline-flex items-center rounded-full border border-border bg-secondary px-4 py-2 text-xs text-secondary-foreground">
						Official system of record · Tanauan Water District, Batangas
					</span>
				</div>
			</aside>

			{/* ── Right Panel — Sign in ──────────────────────────────────── */}
			<main
				className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-background px-6 py-10 px-safe sm:px-10 md:w-1/2 md:px-12 md:py-14"
			>
				<GeometricPattern variant="light" idPrefix="form-light" className="dark:hidden" />
				<GeometricPattern variant="dark" idPrefix="form-dark" className="hidden dark:block" />

				<div className="relative z-10 w-full max-w-md animate-in fade-in slide-in-from-bottom-2 duration-(--duration-enter) ease-out">
					{/* Floating card */}
					<div className="rounded-2xl border border-border bg-card p-6 shadow-xl sm:p-8">
						{/*
						  🔴 NO APPEARANCE CONTROL ON THIS CARD, AND THAT IS DELIBERATE
						  (reversed 2026-09-09; this used to carry one).

						  This screen has one job. A control that changes nothing about
						  signing in was the first thing the eye landed on, above the
						  heading, on the one screen where the heading has to win — and it
						  is not the kind of control a government sign-in page carries.
						  Appearance now lives where the rest of "you" lives, in the
						  account panel behind the header mark.

						  Nobody is stranded by this. The stored default is `system`, so an
						  unsigned-in browser follows the operating system, and the
						  pre-paint bootstrap applies a stored choice here exactly as it
						  does inside — someone who chose dark in the app still gets dark
						  on this screen. Both themes clear AA in §10, so the case this
						  used to serve is comfort, not legibility.
						*/}

						{/*
						  Why an existing session ended, when the proxy ended one. In its
						  own Suspense boundary because `useSearchParams` opts its subtree
						  out of static rendering, and there is no reason for the whole
						  sign-in screen to pay that for a line that is usually absent.
						*/}
						<Suspense fallback={null}>
							<SessionNotice />
						</Suspense>

						<div className="space-y-1.5">
							<h1 className="text-2xl font-semibold tracking-tight text-foreground text-balance">
								Sign in
							</h1>
							<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
								Use the username or email address and the password Tanauan Water District issued to you.
							</p>
						</div>

						<form onSubmit={handleLogin} className="mt-7 space-y-5" noValidate>
							{/*
							  Rendered above the fields and given `role="alert"` by
							  FormAlert, so a screen reader hears the failure at the moment
							  it appears rather than on the next tab stop.
							*/}
							{error && <FormAlert>{error}</FormAlert>}

							<Field label="Username or email" htmlFor="email">
								<EmailInput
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
									aria-invalid={invalid.email || undefined}
								/>
							</Field>

							<Field label="Password" htmlFor="password">
								<PasswordInput
									id="password"
									value={password}
									onChange={setPassword}
									required
									invalid={invalid.password}
									icon={<Lock aria-hidden="true" />}
								/>
							</Field>

							<div className="flex items-center justify-between">
								{/*
								  A real controlled checkbox with a real label. It was
								  previously neither: no state, no handler, no `id` — a
								  control that looked like a setting and did nothing.
								  `htmlFor`/`id` rather than wrapping, so the hit area is the
								  box and its words and nothing else on the row.
								*/}
								<div className="flex items-center gap-2">
									<input
										id="remember"
										name="remember"
										type="checkbox"
										checked={remember}
										onChange={(event) =>
											handleRememberChange(event.target.checked)
										}
										className="size-4 rounded border-input accent-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									/>
									<label
										htmlFor="remember"
										className="text-sm text-foreground select-none"
									>
										Remember me
									</label>
								</div>
								<Link
									href="/forgot-password"
									className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{RESET_COPY.loginLink}
								</Link>
							</div>

							{/*
							  `disabled` while in flight is what prevents the double
							  submit; `aria-busy` says the same thing to assistive
							  technology, which cannot see the label change.
							*/}
							<Button
								type="submit"
								size="lg"
								disabled={loading}
								aria-busy={loading}
								className="h-12 w-full"
							>
								{loading ? (
									<>
										{/*
										  The dots carry the wait; the words carry the meaning.
										  `sr-only` keeps "Signing in…" as the button's
										  accessible name at all times, and `not-sr-only` brings
										  it back on screen for anyone who has asked for reduced
										  motion, who would otherwise be looking at three
										  frozen dots.
										*/}
										<LoadingDots className="motion-reduce:hidden" />
										<span className="sr-only motion-reduce:not-sr-only">
											Signing in{"\u2026"}
										</span>
									</>
								) : (
									"Sign in"
								)}
							</Button>
						</form>

						<p className="mt-6 text-xs leading-normal text-muted-foreground text-pretty">
							Accounts are issued by a Tanauan Water District administrator. There
							are no shared logins — every action taken here is recorded against
							the person who took it.
						</p>
					</div>

					<p className="mt-6 text-center text-xs text-muted-foreground text-pretty md:hidden">
						Official system of record · Tanauan Water District, Batangas
					</p>
				</div>
			</main>
		</div>
	);
}
