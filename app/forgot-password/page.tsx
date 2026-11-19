import { KeyRound, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";

import { AuthPanel, AuthScreen } from "@/components/auth-screen";
import { LinkButton } from "@/components/link-button";
import { RESET_COPY } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Forgot your password",
	robots: { index: false, follow: false },
};

/**
 * What to do about a forgotten password. Since sign-in moved onto the office
 * server there is no mail service, so nothing is sent from here: an
 * administrator or the General Manager issues a one-time reset code from the
 * Users screen, and `/reset-password` redeems it.
 *
 * Nothing on this screen depends on the address of the person reading it, so
 * it cannot be used to find out which addresses have accounts.
 */
export default function ForgotPasswordPage() {
	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{RESET_COPY.forgotHeading}
				</h1>
			</div>

			<AuthPanel icon={<KeyRound aria-hidden="true" className="size-6 text-primary" />}>
				<p className="text-sm leading-relaxed text-pretty">{RESET_COPY.forgotBody}</p>
				<div className="mt-6 flex flex-col gap-3 sm:flex-row">
					<LinkButton href="/reset-password" size="lg" className="press h-12 w-full sm:w-auto">
						{RESET_COPY.haveCode}
					</LinkButton>
					<LinkButton href="/login" variant="outline" size="lg" className="press h-12 w-full sm:w-auto">
						Return to sign in
					</LinkButton>
				</div>
			</AuthPanel>

			<p className="mt-6 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground text-pretty">
				<ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
				<span>{RESET_COPY.forgotSafety}</span>
			</p>
		</AuthScreen>
	);
}
