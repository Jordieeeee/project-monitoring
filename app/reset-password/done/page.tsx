import { CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";

import { AuthPanel, AuthScreen } from "@/components/auth-screen";
import { LinkButton } from "@/components/link-button";
import { FLOW_DETAIL, RESET_COPY } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Password updated",
	robots: { index: false, follow: false },
};

/**
 * The end of the flow, and a PUBLIC route on purpose.
 *
 * By the time anyone reads this, `completePasswordSetup` has called
 * `signOut({ scope: "global" })` — which revokes every refresh token on the
 * account INCLUDING the one that got them here. There is no session left to
 * authenticate this screen with, so a route guard would bounce the user to
 * /login at the exact moment the system owes them a confirmation that the
 * thing they just did worked. The proxy treats `/reset-password` and
 * everything under it as public for this reason.
 *
 * It says the sign-out happened rather than leaving it to be discovered. A
 * General Manager who resets his password because he thinks someone else had
 * it needs to be told that the other party's session is dead — that is the
 * outcome he was actually buying, and it is invisible otherwise. It also
 * pre-empts the support call from the person whose phone has just logged
 * itself out.
 *
 * One action, and it is the only thing left to do.
 */
export default function ResetDonePage() {
	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.recovery.doneHeading}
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
					{FLOW_DETAIL.recovery.doneBody}
				</p>

				<p className="mt-4 text-sm leading-relaxed text-muted-foreground text-pretty">
					Sign in with the new password. If you did not make this change,
					contact a Tanauan Water District administrator now.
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
