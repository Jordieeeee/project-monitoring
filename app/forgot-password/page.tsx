import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth-screen";
import { RESET_COPY } from "@/lib/password-reset";

import { RequestForm } from "./_components/request-form";

export const metadata: Metadata = {
	title: "Reset your password",
	robots: { index: false, follow: false },
};

/**
 * Step one of three, and a REAL ROUTE rather than a dialog on the sign-in
 * screen.
 *
 * The reset link arrives by email and is opened in a fresh browser context —
 * frequently on a different device from the one that asked for it. A modal has
 * no URL, so it cannot be linked to, cannot be returned to, and cannot be the
 * destination of anything in an inbox. Each step of this flow therefore has an
 * address of its own. Do not regress this into a dialog.
 *
 * A server component wrapping one client island: nothing on this page needs
 * the browser except the form itself.
 */
export default function ForgotPasswordPage() {
	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{RESET_COPY.requestHeading}
				</h1>
				<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
					{RESET_COPY.requestSubhead}
				</p>
			</div>

			<RequestForm />
		</AuthScreen>
	);
}
