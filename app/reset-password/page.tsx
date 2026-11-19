import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth-screen";
import { AccountCodeFlow } from "@/components/account-code-flow";
import { FLOW_DETAIL } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Reset your password",
	robots: { index: false, follow: false },
};

/**
 * Where a reset code is redeemed. `/set-password`'s twin
 * (`components/account-code-flow.tsx`); only RESET codes are accepted here, and
 * completing it signs the account out on every device.
 *
 * Public, like the sign-in screen: the person has forgotten their password.
 */
export default async function ResetPasswordPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const { code } = await searchParams;

	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.recovery.heading}
				</h1>
			</div>

			{/* The code from a shared link only pre-fills the field; nothing is spent by opening the page. */}
			<AccountCodeFlow flow="recovery" initialCode={typeof code === "string" ? code.slice(0, 64) : ""} />
		</AuthScreen>
	);
}
