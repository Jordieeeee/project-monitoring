"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useState } from "react";

import { TwdSeal } from "@/components/brand";
import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { PasswordInput } from "@/components/password-input";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RESET_COPY } from "@/lib/password-reset";
import { createClient } from "@/lib/supabase/client";

import { SessionNotice } from "./_components/session-notice";

/**
 * 🔴 SIGN-IN FAILURES ARE DELIBERATELY INDISTINGUISHABLE FROM EACH OTHER.
 *
 * Wrong password, no such account, account not yet confirmed, account
 * deactivated — all four produce the SAME sentence. Anything that lets the
 * answers be told apart turns this form into an oracle for "does
 * gm@tanauanwd.gov.ph exist?", which is the first step of a targeted attack on
 * a named government officer, and it is answerable by anyone on the internet.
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
*/
const GENERIC_SIGN_IN_FAILURE =
	"Incorrect email or password. Check for a typo — the password is case-sensitive. If you still cannot get in, use the “Forgot password?” link above.";

function plainAuthError(message: string): string {
	const normalised = message.toLowerCase();
	if (
		normalised.includes("too many requests") ||
		normalised.includes("rate limit")
	) {
		return "Too many sign-in attempts from this device. Wait a minute, then try again.";
	}
	if (
		normalised.includes("failed to fetch") ||
		normalised.includes("networkerror") ||
		normalised.includes("network request failed")
	) {
		return "Could not reach the server. Check your internet connection and try again.";
	}
	return GENERIC_SIGN_IN_FAILURE;
}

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
 */
export default function LoginPage() {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(false);
	const router = useRouter();

	async function handleLogin(event: { preventDefault: () => void }) {
		event.preventDefault();
		setLoading(true);
		setError("");

		try {
			const supabase = createClient();
			const { error } = await supabase.auth.signInWithPassword({
				email,
				password,
			});

			if (error) {
				// Only the FAILURE path releases the button. The user is staying on
				// this screen, and the error message below is now the feedback.
				setLoading(false);
				setError(plainAuthError(error.message));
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
			router.push("/dashboard");
			router.refresh();
		} catch (cause) {
			// `signInWithPassword` reports auth and network failures through its
			// return value, so reaching here means something unexpected threw.
			// The button must still be released, or the form is dead until reload.
			setLoading(false);
			setError(
				plainAuthError(cause instanceof Error ? cause.message : String(cause)),
			);
		}
	}

	return (
		/*
		  SPLIT AT `lg`, STACKED BELOW IT.

		  Left: the institution, on the same navy band the signed-in header uses,
		  so the first screen and every screen after it are recognisably one
		  system. Right: the form, on the plain paper surface — legibility of the
		  eight fields someone actually has to fill beats visual interest, so the
		  identity panel never sits behind the inputs.

		  Below `lg` the navy panel becomes a compact strip above the form rather
		  than disappearing: an auditor opening this on a phone still has to be
		  able to tell whose system it is before typing anything. `min-h-dvh`
		  rather than `min-h-screen` because `vh` on mobile Safari is the
		  *largest* viewport, which pushes the sign-in button under the URL bar.
		*/
		<div className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:grid-cols-2">
			{/* ── Institution ─────────────────────────────────────────────── */}
			<aside className="header-band flex flex-col justify-between gap-8 px-6 pt-8 pb-8 px-safe sm:px-10 lg:px-12 lg:py-14">
				<div className="flex items-center gap-4">
					<TwdSeal size={56} priority className="lg:hidden" />
					<TwdSeal size={72} priority className="hidden lg:block" />
					<div className="min-w-0 leading-tight">
						<div className="text-base font-semibold tracking-tight text-balance lg:text-lg">
							Tanauan Water District
						</div>
						<div className="text-sm text-muted-foreground">
							Batangas, Philippines
						</div>
					</div>
				</div>

				<div className="hidden max-w-md lg:block">
					<p className="eyebrow">Project monitoring</p>
					<p className="mt-3 text-lg leading-relaxed text-balance">
						The District&rsquo;s record of the water infrastructure works
						carried out by South Luzon Water under their joint venture.
					</p>
					<p className="mt-4 text-sm leading-relaxed text-muted-foreground text-pretty">
						South Luzon Water files progress for each reporting period; the
						General Manager reviews, returns or approves it. Every submission,
						decision and correction is recorded permanently against the person
						who made it.
					</p>
				</div>

				<p className="hidden text-xs text-muted-foreground lg:block">
					Official system of record · Tanauan Water District, Batangas
				</p>
			</aside>

			{/* ── Sign in ─────────────────────────────────────────────────── */}
			<main className="flex flex-1 flex-col justify-center px-6 py-10 px-safe sm:px-10 lg:px-12 lg:py-14">
				<div className="w-full max-w-sm animate-in fade-in slide-in-from-bottom-2 duration-(--duration-enter) ease-out lg:mx-auto lg:max-w-md">
					{/*
					  APPEARANCE IS SETTABLE BEFORE SIGNING IN. Someone reading this
					  screen outdoors on a site, or at night, should not have to
					  authenticate first to make it legible — and a preference set here
					  is the same stored preference the signed-in shell reads, so it
					  carries straight through.

					  It sits on the paper column rather than on the navy panel: the
					  navy panel is the institution's identity and takes no controls,
					  and the `paper` variant is the one measured against these
					  surfaces. Right-aligned above the heading, so it never competes
					  with "Sign in" for first read.
					*/}
					<div className="mb-6 flex justify-end">
						<ThemeSwitcher surface="paper" />
					</div>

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
						<h1 className="text-2xl font-semibold tracking-tight text-balance">
							Sign in
						</h1>
						<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
							{/* The one plain line saying what this is, kept on every width. */}
							<span className="lg:hidden">
								Monitoring the progress of the District&rsquo;s water
								infrastructure projects, carried out by South Luzon Water.{" "}
							</span>
							Use the account issued to you.
						</p>
					</div>

					<form onSubmit={handleLogin} className="mt-7 space-y-5" noValidate>
						{/*
						  Rendered above the fields and given `role="alert"` by
						  FormAlert, so a screen reader hears the failure at the moment
						  it appears rather than on the next tab stop.
						*/}
						{error && <FormAlert>{error}</FormAlert>}

						<Field label="Email address" htmlFor="email">
							<Input
								id="email"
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
								aria-invalid={error !== "" || undefined}
								className="h-11"
							/>
						</Field>

						{/*
						  THE RECOVERY ENTRY POINT, on the password label's own row.

						  It sits there rather than under the field or under the
						  submit button because that is where the eye already is at
						  the moment the password will not come to mind. Under the
						  field it would also sit between the input and its own
						  error message, which is the worst place on the form to put
						  anything competing for attention.

						  It is a plain `<Link>`, not a dialog trigger: the reset
						  link arrives by email and is opened in a fresh browser
						  context — often on another device — so every step of that
						  flow needs a real URL to be the destination of.
						*/}
						<Field
							label="Password"
							htmlFor="password"
							action={
								<Link
									href="/forgot-password"
									className="press rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{RESET_COPY.loginLink}
								</Link>
							}
						>
							<PasswordInput
								id="password"
								value={password}
								onChange={setPassword}
								required
								invalid={error !== ""}
							/>
						</Field>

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
							{loading ? "Signing in…" : "Sign in"}
						</Button>
					</form>

					<p className="mt-6 text-xs leading-normal text-muted-foreground text-pretty">
						Accounts are issued by a Tanauan Water District administrator. There
						are no shared logins — every action taken here is recorded against
						the person who took it.
					</p>

					<p className="mt-8 border-t pt-5 text-xs text-muted-foreground text-pretty lg:hidden">
						Official system of record · Tanauan Water District, Batangas
					</p>
				</div>
			</main>
		</div>
	);
}
