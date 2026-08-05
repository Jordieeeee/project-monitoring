"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { TwdSeal } from "@/components/brand";
import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";

/**
 * Supabase speaks in its own vocabulary. "Invalid login credentials" tells a
 * water-district clerk nothing about what to do next, and neither does
 * "Email not confirmed". This maps the messages a person can actually hit to
 * plain language that names the problem and the fix.
 *
 * Unrecognised messages fall through unchanged rather than being replaced with
 * a vague catch-all: a message we have not seen before is more useful to the
 * person reading it, and to the administrator they will ring, than "Something
 * went wrong."
 */
function plainAuthError(message: string): string {
	const normalised = message.toLowerCase();
	if (normalised.includes("invalid login credentials")) {
		return "That email address and password do not match an account. Check for a typo, and remember the password is case-sensitive. If you have forgotten it, ask a TWD administrator to reset it.";
	}
	if (normalised.includes("email not confirmed")) {
		return "This account has not been confirmed yet. Ask the TWD administrator who issued it to finish setting it up.";
	}
	if (normalised.includes("too many requests") || normalised.includes("rate limit")) {
		return "Too many sign-in attempts. Wait a minute, then try again.";
	}
	if (normalised.includes("failed to fetch") || normalised.includes("network")) {
		return "Could not reach the server. Check your internet connection and try again.";
	}
	return message;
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
		const supabase = createClient();
		const { error } = await supabase.auth.signInWithPassword({
			email,
			password,
		});
		setLoading(false);
		if (error) {
			setError(plainAuthError(error.message));
			return;
		}
		router.push("/dashboard");
		router.refresh();
	}

	return (
		<div className="flex min-h-screen flex-col items-center justify-center px-6 py-12">
			<main className="w-full max-w-sm">
				<div className="flex items-center gap-3.5">
					<TwdSeal size={52} priority />
					<div className="min-w-0 leading-tight">
						<div className="eyebrow">Tanauan Water District</div>
						<div className="text-sm font-medium">Batangas, Philippines</div>
					</div>
				</div>

				<div className="mt-6 space-y-1.5">
					<h1 className="text-2xl font-semibold tracking-tight text-balance">
						Project Monitoring
					</h1>
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						Where South Luzon Water files monthly progress on the District&rsquo;s
						water infrastructure projects, and the District reviews and approves
						it. Sign in with the account issued to you.
					</p>
				</div>

				<form onSubmit={handleLogin} className="mt-7 space-y-5">
					{error && <FormAlert>{error}</FormAlert>}

					<Field label="Email address" htmlFor="email">
						<Input
							id="email"
							name="email"
							type="email"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
							autoComplete="username"
							autoFocus
							required
							aria-invalid={error !== "" || undefined}
						/>
					</Field>

					<Field label="Password" htmlFor="password">
						<Input
							id="password"
							name="password"
							type="password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							autoComplete="current-password"
							required
							aria-invalid={error !== "" || undefined}
						/>
					</Field>

					<Button type="submit" size="lg" disabled={loading} className="w-full">
						{loading ? "Signing in…" : "Sign in"}
					</Button>
				</form>

				<p className="mt-6 text-xs leading-normal text-muted-foreground text-pretty">
					Accounts are issued by a Tanauan Water District administrator. There
					are no shared logins — every action taken here is recorded against the
					person who took it.
				</p>
			</main>
		</div>
	);
}
