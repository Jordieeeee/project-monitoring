import { CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";

import { AuthPanel, AuthScreen } from "@/components/auth-screen";
import { LinkButton } from "@/components/link-button";
import { FLOW_DETAIL, RESET_COPY } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Your account is ready",
	robots: { index: false, follow: false },
};

/**
 * The end of the invite flow, and a PUBLIC route on purpose.
 *
 * The new account has no session yet (activation signs nothing in), so a route
 * guard would bounce a brand new user to /login at the exact moment the system
 * owes them confirmation that they now have an account. The proxy treats
 * `/set-password` and everything under it as public for that reason.
 *
 * It reminds the person which address to sign in with: the one shown above
 * the password form, chosen by the administrator who created the account.
 */
export default function SetPasswordDonePage() {
	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.invite.doneHeading}
				</h1>
			</div>

			<AuthPanel
				icon={
					<CheckCircle2
						aria-hidden="true"
						className="size-6 text-status-completed-foreground"
					/>
				}
			>
				<p className="text-sm leading-relaxed text-pretty">
					{FLOW_DETAIL.invite.doneBody}
				</p>

				<p className="mt-4 text-sm leading-relaxed text-muted-foreground text-pretty">
					Sign in with the email address shown when you entered your setup
					code. If you did not expect this account, contact a Tanauan Water
					District administrator.
				</p>

				<div className="mt-6">
					<LinkButton href="/login" size="lg" className="press h-12 w-full">
						{RESET_COPY.doneAction}
					</LinkButton>
				</div>
			</AuthPanel>
		</AuthScreen>
	);
}
