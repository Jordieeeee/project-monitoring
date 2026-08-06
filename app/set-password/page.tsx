import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth-screen";
import { PasswordLinkFlow } from "@/components/password-link-flow";
import { FLOW_DETAIL, initialResetState } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Set your password",
	robots: { index: false, follow: false },
};

/**
 * Where an emailed INVITE lands — the first screen of this system a new user
 * ever sees.
 *
 * It is `/reset-password`'s twin and shares every line of its implementation
 * (`components/password-link-flow.tsx`); what differs is the OTP type verified,
 * the words in `FLOW_DETAIL.invite`, and the fact that completing it ALSO flips
 * the account from `PENDING_ACTIVATION` to `ACTIVE`.
 *
 * 🔴 NO AUTH CALL ON MOUNT, for the reason set out on the flow component: the
 * link has just travelled through a government mail system whose scanners GET
 * every URL they see, and the token is single-use. The consequence of getting
 * this wrong is worse here than on the recovery screen — a burnt invite has no
 * self-service remedy at all, because public signup is disabled and a
 * `PENDING_ACTIVATION` account cannot use the password-reset flow either.
 *
 * 🔴 A SEPARATE PATH FROM `/reset-password`, NOT A `?type=` ON IT. The proxy
 * confines an invite session to this path and a recovery session to that one,
 * which is only enforceable if they ARE two paths. It also has to be on the
 * Supabase redirect allowlist in its own right — see the operator checklist.
 *
 * `searchParams` is a Promise in Next 16 and is awaited.
 */
export default async function SetPasswordPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams;

	const first = (value: string | string[] | undefined): string | null =>
		Array.isArray(value) ? (value[0] ?? null) : (value ?? null);

	const initialState = initialResetState({
		flow: "invite",
		tokenHash: first(params.token_hash),
		type: first(params.type),
		error: first(params.error) ?? first(params.error_description),
		errorCode: first(params.error_code),
	});

	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.invite.heading}
				</h1>
			</div>

			<PasswordLinkFlow flow="invite" initialState={initialState} />
		</AuthScreen>
	);
}
