import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthScreen } from "@/components/auth-screen";
import { currentSession } from "@/lib/auth";

import { TemporaryPasswordForm } from "./_components/temporary-password-form";

export const metadata: Metadata = { title: "Choose your password", robots: { index: false, follow: false } };

/**
 * Where an account with an administrator-chosen password is held until it
 * chooses its own. The proxy sends every other route here, and this page uses
 * `currentSession()` rather than `getCurrentUser()` because the latter would
 * redirect back to this same page.
 */
export default async function ChangePasswordPage() {
	const current = await currentSession();
	if (!current) redirect("/login");
	if (!current.user.mustChangePassword) redirect("/dashboard");
	const { user } = current;

	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">Choose your own password</h1>
				<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
					Welcome, {user.name}. You signed in with a temporary password that an administrator set for you. Replace it with one only you know before continuing.
				</p>
			</div>
			<div className="rounded-xl border bg-card p-5 sm:p-6">
				<KeyRound aria-hidden="true" className="mb-4 size-6 text-primary" />
				<TemporaryPasswordForm email={user.email} />
			</div>
		</AuthScreen>
	);
}
