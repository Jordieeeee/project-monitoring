import type { Metadata } from "next";

import { AuthScreen } from "@/components/auth-screen";
import { PasswordLinkFlow } from "@/components/password-link-flow";
import { FLOW_DETAIL, initialResetState } from "@/lib/password-reset";

export const metadata: Metadata = {
	title: "Reset your password",
	robots: { index: false, follow: false },
};

/**
 * Where an emailed RECOVERY link lands. Its twin is `/set-password`, which is
 * the same screen for an invite; both render `PasswordLinkFlow`, and the only
 * thing this file decides is which flow that is.
 *
 * 🔴 THIS SERVER COMPONENT PERFORMS NO AUTH CALL, and neither does the client
 * island it renders. It reads the query string, turns it into a starting state
 * with a PURE function, and renders. That is the whole defence against the
 * mail scanner problem described at length in
 * `components/password-link-flow.tsx`: a Safe Links crawler GETting this URL
 * gets HTML and spends nothing.
 *
 * Do not add a `getUser()`, a `verifyOtp()`, or a redirect based on session
 * here. The exchange belongs to a button.
 *
 * ── WHAT THE URL CARRIES ──────────────────────────────────────────────────
 * `token_hash` and `type`, because the recovery email template uses
 * `{{ .TokenHash }}` rather than `{{ .ConfirmationURL }}`. That is a required
 * piece of deployment configuration, not a preference, and it is written up in
 * CLAUDE.md §4. With the default template the emailed URL points at Supabase's
 * own `/auth/v1/verify` endpoint instead, which consumes the token server-side
 * before this page is ever reached — no amount of care in this file can
 * protect a token a scanner already redeemed at Supabase. The INVITE template
 * is a separate template with the same defect and needs the same fix.
 *
 * `type` is checked against this page's flow, so an invite token arriving here
 * lands on the dead-link panel instead of being verified as a recovery.
 *
 * `error` / `error_code` are read too: when Supabase rejects a link at its own
 * endpoint it redirects here with those set, and `initialResetState` maps them
 * onto the same dead-link screen a locally-detected failure produces, so the
 * reader never sees two different explanations of one event.
 *
 * `searchParams` is a Promise in Next 16 and is awaited.
 */
export default async function ResetPasswordPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams;

	const first = (value: string | string[] | undefined): string | null =>
		Array.isArray(value) ? (value[0] ?? null) : (value ?? null);

	const initialState = initialResetState({
		flow: "recovery",
		tokenHash: first(params.token_hash),
		type: first(params.type),
		error: first(params.error) ?? first(params.error_description),
		errorCode: first(params.error_code),
	});

	return (
		<AuthScreen showThemeSwitcher={false}>
			<div className="mb-7 space-y-2">
				<h1 className="text-2xl font-semibold tracking-tight text-balance">
					{FLOW_DETAIL.recovery.heading}
				</h1>
			</div>

			<PasswordLinkFlow flow="recovery" initialState={initialState} />
		</AuthScreen>
	);
}
