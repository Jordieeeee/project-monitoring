import "server-only";

import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import {
	ProvisioningProviderError,
	type InviteInput,
	type ProvisioningProvider,
} from "@/lib/user-provisioning/provider";

/**
 * The production `ProvisioningProvider`: Supabase Auth, via the secret key.
 *
 * It lives under `lib/server/` rather than beside its interface because it is
 * `server-only` and CLAUDE.md §9 keeps server-only code here. The interface and
 * the test double stay in `lib/user-provisioning/provider.ts`, which is pure,
 * so a test can import the double without dragging the secret key's module into
 * its graph.
 *
 * Nothing in this file makes an authorization decision. By the time any method
 * is called, `lib/user-provisioning/policy.ts` has already decided that the
 * actor may do this — the same division `lib/server/attachments/storage.ts`
 * keeps with the attachment actions.
 */

/** Effectively permanent. GoTrue wants a duration string, not a flag. */
const BAN_FOREVER = "876000h"; // 100 years

function isAlreadyRegistered(message: string, code?: string): boolean {
	const text = `${code ?? ""} ${message}`.toLowerCase();
	return (
		text.includes("already registered") ||
		text.includes("already been registered") ||
		text.includes("email_exists") ||
		text.includes("user already exists")
	);
}

export class SupabaseProvisioningProvider implements ProvisioningProvider {
	async invite(input: InviteInput): Promise<{ authUserId: string }> {
		const admin = createAdminClient();

		const { data, error } = await admin.auth.admin.inviteUserByEmail(
			input.email,
			{ data: input.metadata, redirectTo: input.redirectTo },
		);

		if (error) {
			/*
			  🔴 "ALREADY REGISTERED" IS A STATE, NOT A CRASH.

			  An `auth.users` row can exist with NO profile row behind it: left by
			  an earlier provisioning failure whose compensating delete did not
			  run, or created by hand in the Supabase dashboard — which is how all
			  three current accounts were made. The caller's preflight check looks
			  at OUR table and finds nothing, so it happily proceeds, and this is
			  where the truth surfaces.

			  It is given a `kind` so the action can turn it into a sentence an
			  administrator can act on. Letting Supabase's own wording reach the
			  screen would tell a TWD administrator that an address they have
			  never seen before is "already registered", with nothing to do next.
			*/
			if (isAlreadyRegistered(error.message, error.code)) {
				throw new ProvisioningProviderError(
					"already_registered",
					error.message,
				);
			}
			throw new ProvisioningProviderError("unavailable", error.message);
		}

		const authUserId = data?.user?.id;
		if (!authUserId) {
			// Should not happen — but returning undefined here would write a
			// profile row with an empty primary key, which is far worse than a
			// clear failure the administrator can retry.
			throw new ProvisioningProviderError(
				"unavailable",
				"Supabase accepted the invitation but returned no user id.",
			);
		}

		return { authUserId };
	}

	/**
	 * Send the invitation again.
	 *
	 * 🟡 UNVERIFIED AGAINST THIS PROJECT, AND DELIBERATELY SO: GoTrue's `/invite`
	 * endpoint re-sends for an address whose account exists but is unconfirmed,
	 * and refuses for one that is confirmed. That is the documented behaviour of
	 * the endpoint but it is not stated in Supabase's own reference, and it
	 * cannot be checked from the integration suite without sending real mail on
	 * a project whose email quota is already the constraint (CLAUDE.md §4).
	 *
	 * So BOTH outcomes are handled rather than one being assumed. If it refuses,
	 * `already_registered` is not swallowed — it is genuinely useful here, since
	 * for a resend it means the invitee has already set a password, which the
	 * caller turns into "this account is already active, refresh the list".
	 */
	async resendInvite(input: { email: string; redirectTo: string }): Promise<void> {
		const admin = createAdminClient();

		const { error } = await admin.auth.admin.inviteUserByEmail(input.email, {
			redirectTo: input.redirectTo,
		});

		if (error) {
			if (isAlreadyRegistered(error.message, error.code)) {
				throw new ProvisioningProviderError(
					"already_registered",
					error.message,
				);
			}
			throw new ProvisioningProviderError("unavailable", error.message);
		}
	}

	/**
	 * 🔴 REVOCATION IS NOT OPTIONAL AND IS NOT THE SAME AS BANNING.
	 *
	 * A Supabase access token is a signed JWT. Banning the account stops the
	 * next REFRESH, but the token already in the deactivated person's browser
	 * stays cryptographically valid until it expires — up to an hour of
	 * continued access to a government record after TWD decided to withdraw it.
	 *
	 * 🟡 AND `auth-js` HAS NO WAY TO DO THIS BY USER ID. Verified by reading the
	 * installed package: `GoTrueAdminApi.signOut(jwt, scope)`
	 * (`node_modules/@supabase/auth-js/dist/main/GoTrueAdminApi.js:67`) requires
	 * the USER'S OWN JWT, which an administrator deactivating somebody else's
	 * account does not have and must not have. There is no admin
	 * logout-by-id method.
	 *
	 * So revocation is done where the sessions actually live. GoTrue stores them
	 * in `auth.sessions` and `auth.refresh_tokens`, and a refresh validates the
	 * row; deleting them makes every outstanding refresh token unusable
	 * immediately. Prisma connects as `postgres`, and that role's DELETE
	 * privilege on both tables was CHECKED against this project's database
	 * rather than assumed (`has_table_privilege` → true for both).
	 *
	 * 🟡 THIS IS THE ONE WRITE THIS SYSTEM MAKES INTO GoTrue's SCHEMA, and it is
	 * a data write, never a migration — `auth.users` and its neighbours are not
	 * ours to alter (CLAUDE.md §4). Both table names have been stable across
	 * GoTrue for years, but if a future version renames them this call fails
	 * loudly, the deactivation is rolled back, and the administrator is told —
	 * which is the correct outcome, because a deactivation that leaves live
	 * sessions is not a deactivation.
	 *
	 * The last line of defence is not this method anyway: the proxy rejects any
	 * request whose profile row is not `ACTIVE`, so even a surviving JWT reaches
	 * nothing. Revocation is what makes that true at Supabase as well as here.
	 */
	async revokeSessions(authUserId: string): Promise<void> {
		await prisma.$transaction([
			prisma.$executeRaw`DELETE FROM auth.refresh_tokens WHERE session_id IN (SELECT id FROM auth.sessions WHERE user_id = ${authUserId}::uuid)`,
			prisma.$executeRaw`DELETE FROM auth.sessions WHERE user_id = ${authUserId}::uuid`,
		]);
	}

	async setBanned(authUserId: string, banned: boolean): Promise<void> {
		const admin = createAdminClient();

		const { error } = await admin.auth.admin.updateUserById(authUserId, {
			ban_duration: banned ? BAN_FOREVER : "none",
		});
		if (error) {
			throw new ProvisioningProviderError("unavailable", error.message);
		}
	}

	/**
	 * 🔴 COMPENSATING ROLLBACK ONLY — see the interface. The only caller is the
	 * failure path of `inviteUser`, undoing an auth user whose profile row could
	 * not be written. A person is never deleted from this system.
	 */
	async hardDelete(authUserId: string): Promise<void> {
		const admin = createAdminClient();

		const { error } = await admin.auth.admin.deleteUser(authUserId);
		if (error) {
			throw new ProvisioningProviderError("unavailable", error.message);
		}
	}
}

/**
 * The provider in force.
 *
 * A module-level default with a test seam rather than a parameter threaded
 * through every action signature: the actions are called by React from a form,
 * so an injected argument would have to be serialisable across the server-action
 * boundary — it cannot be. `setProvisioningProvider` is exported for the
 * integration suite, which swaps in `FakeProvisioningProvider` so no test ever
 * sends mail or consumes the project's email quota.
 */
let provider: ProvisioningProvider | null = null;

export function provisioningProvider(): ProvisioningProvider {
	if (!provider) provider = new SupabaseProvisioningProvider();
	return provider;
}

/** Test seam. Passing `null` restores the real Supabase provider. */
export function setProvisioningProvider(next: ProvisioningProvider | null): void {
	provider = next;
}
