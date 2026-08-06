/**
 * The seam between "issue an account" and "Supabase issues an account".
 *
 * Pure and dependency-free — the interface and the test double live here, and
 * the real implementation lives in `lib/server/users/provider.ts` because it
 * needs the secret key and therefore `server-only` (CLAUDE.md §9 keeps
 * server-only code under `lib/server/`).
 *
 * 🔴 THE SEAM EXISTS FOR ONE CONCRETE REASON: INTEGRATION TESTS MUST NEVER HIT
 * THE REAL MAILER.
 *
 * This is not an abstraction added on principle. Supabase caps outbound auth
 * mail per PROJECT, and that cap has already been hit in this project once —
 * `over_email_send_rate_limit` after two sends on 2026-08-06, which is what
 * established that custom SMTP is not configured (CLAUDE.md §4). An integration
 * suite that invited a handful of `__itest7__` users on every run would send
 * real email to real (invalid) addresses and consume the same quota the
 * District's actual password resets need. It would also be slow, flaky, and
 * dependent on a third party being up.
 *
 * So the tests inject `FakeProvisioningProvider`, which records what it was
 * asked to do and sends nothing. Everything else — the authorization, the
 * transaction, the last-admin guard, the compensating rollback, the audit rows
 * — is exercised against the real database exactly as in production.
 */

export type InviteInput = {
	/** Already normalised (trimmed, lowercased) by the caller. */
	email: string;
	/** Written to `auth.users.user_metadata`. Never authoritative. */
	metadata: Record<string, unknown>;
	/** Absolute URL the emailed link must land on. */
	redirectTo: string;
};

/**
 * A failure the caller has to handle differently from "it broke".
 *
 * `already_registered` is the one that matters: an `auth.users` row can exist
 * with no profile row behind it — left by an earlier partial failure, or by an
 * account created by hand in the dashboard — and Supabase answers an invite for
 * that address with an "already registered" error. Letting that string reach an
 * administrator's screen would be useless; it is a specific, recoverable state
 * with a specific remedy, so it gets a type.
 */
export class ProvisioningProviderError extends Error {
	readonly kind: "already_registered" | "unavailable";

	constructor(kind: "already_registered" | "unavailable", message: string) {
		super(message);
		this.name = "ProvisioningProviderError";
		this.kind = kind;
	}
}

export interface ProvisioningProvider {
	invite(input: InviteInput): Promise<{ authUserId: string }>;
	resendInvite(input: { email: string; redirectTo: string }): Promise<void>;
	/** Revoke every refresh token on the account. Banning alone does not. */
	revokeSessions(authUserId: string): Promise<void>;
	setBanned(authUserId: string, banned: boolean): Promise<void>;
	/**
	 * 🔴 COMPENSATING ROLLBACK ONLY. See §6.3 — the ONLY legitimate call site is
	 * the failure path of `inviteUser`, undoing an auth user whose profile row
	 * could not be written. Nothing in this system deletes a person: reports,
	 * review decisions and audit rows all reference `users.id`, and removing one
	 * would destroy the record this product exists to keep. Deactivation is the
	 * operation; this is garbage collection on a row that never became an
	 * account.
	 */
	hardDelete(authUserId: string): Promise<void>;
}

/* =============================================================================
   THE TEST DOUBLE
   ========================================================================== */

export type FakeCall =
	| { type: "invite"; email: string; redirectTo: string; metadata: Record<string, unknown> }
	| { type: "resendInvite"; email: string; redirectTo: string }
	| { type: "revokeSessions"; authUserId: string }
	| { type: "setBanned"; authUserId: string; banned: boolean }
	| { type: "hardDelete"; authUserId: string };

/**
 * Records calls, sends nothing, and can be told to fail on demand.
 *
 * The failure switches are not padding: two of the module's hardest guarantees
 * — the compensating delete, and the `RECONCILIATION_REQUIRED` audit row when
 * the compensating delete ALSO fails — are unreachable without being able to
 * make a provider call fail deliberately. Against the real Supabase those paths
 * could only be tested by breaking Supabase.
 */
export class FakeProvisioningProvider implements ProvisioningProvider {
	readonly calls: FakeCall[] = [];

	/** Ids handed back by `invite`, in order. Falls back to a generated one. */
	nextAuthUserIds: string[] = [];

	failInviteWith: ProvisioningProviderError | Error | null = null;
	failResendWith: Error | null = null;
	failHardDeleteWith: Error | null = null;
	failRevokeWith: Error | null = null;
	failSetBannedWith: Error | null = null;

	async invite(input: InviteInput): Promise<{ authUserId: string }> {
		this.calls.push({
			type: "invite",
			email: input.email,
			redirectTo: input.redirectTo,
			metadata: input.metadata,
		});
		if (this.failInviteWith) throw this.failInviteWith;
		const authUserId =
			this.nextAuthUserIds.shift() ?? globalThis.crypto.randomUUID();
		return { authUserId };
	}

	async resendInvite(input: { email: string; redirectTo: string }): Promise<void> {
		this.calls.push({ type: "resendInvite", ...input });
		if (this.failResendWith) throw this.failResendWith;
	}

	async revokeSessions(authUserId: string): Promise<void> {
		this.calls.push({ type: "revokeSessions", authUserId });
		if (this.failRevokeWith) throw this.failRevokeWith;
	}

	async setBanned(authUserId: string, banned: boolean): Promise<void> {
		this.calls.push({ type: "setBanned", authUserId, banned });
		if (this.failSetBannedWith) throw this.failSetBannedWith;
	}

	async hardDelete(authUserId: string): Promise<void> {
		this.calls.push({ type: "hardDelete", authUserId });
		if (this.failHardDeleteWith) throw this.failHardDeleteWith;
	}

	/** Every call of one kind, in order. */
	callsOfType<T extends FakeCall["type"]>(
		type: T,
	): Extract<FakeCall, { type: T }>[] {
		return this.calls.filter(
			(call): call is Extract<FakeCall, { type: T }> => call.type === type,
		);
	}

	reset(): void {
		this.calls.length = 0;
		this.nextAuthUserIds = [];
		this.failInviteWith = null;
		this.failResendWith = null;
		this.failHardDeleteWith = null;
		this.failRevokeWith = null;
		this.failSetBannedWith = null;
	}
}
