import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth-screen";
import { AccountCodeFlow } from "@/components/account-code-flow";
import { FLOW_DETAIL } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Set your password",
	robots: { index: false, follow: false },
};

/**
 * Where a new account's setup code is redeemed: the first screen of this system
 * a new user ever sees. `/reset-password`'s twin (`components/account-code-flow.tsx`);
 * what differs is the words in `FLOW_DETAIL.invite`, that only INVITE codes are
 * accepted, and that completing it also moves the account from
 * `PENDING_ACTIVATION` to `ACTIVE`.
 *
 * Public, like the sign-in screen: the person has no password yet.
 */
export default async function SetPasswordPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const { code } = await searchParams;

	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.invite.heading}
				</h1>
			</div>

			{/* The code from a shared link only pre-fills the field; nothing is spent by opening the page. */}
			<AccountCodeFlow flow="invite" initialCode={typeof code === "string" ? code.slice(0, 64) : ""} />
		</AuthScreen>
	);
}
