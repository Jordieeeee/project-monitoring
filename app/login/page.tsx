"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Field } from "@/components/field";
import { FormAlert } from "@/components/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { APP_NAME } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";

/**
 * The first screen anyone sees, and the only one outside the app shell.
 *
 * It is a real `<form>`: the previous version wired the button's onClick
 * directly, so pressing Enter in the password field did nothing — the single
 * most common way anyone signs in. Labels are real `<label>` elements rather
 * than placeholders, which vanish the moment a character is typed and take the
 * field's meaning with them.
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
			setError(error.message);
			return;
		}
		router.push("/dashboard");
		router.refresh();
	}

	return (
		<div className="flex min-h-screen flex-col items-center justify-center px-6 py-12">
			<main className="w-full max-w-sm">
				<div className="space-y-1.5">
					<h1 className="text-2xl font-semibold tracking-tight text-balance">
						{APP_NAME}
					</h1>
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						Tanauan Water District&rsquo;s record of the water infrastructure
						works executed by South Luzon Water. Sign in with the account issued
						to you.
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
