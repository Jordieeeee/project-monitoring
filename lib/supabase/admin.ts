import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * The Supabase ADMIN client — GoTrue's `auth.admin.*` surface.
 *
 * 🔴 THIS IS THE THIRD USE OF THE SECRET KEY IN THIS PROJECT, AND CLAUDE.md §5
 * SAYS NOT TO ADD ONE WITHOUT THE SAME KIND OF REASON THE OTHER TWO HAVE. Here
 * it is: `inviteUserByEmail`, `updateUserById`, `signOut(jwt, scope)` and
 * `deleteUser` are administrative operations on `auth.users`, which is GoTrue's
 * own schema. There is no other credential that can perform them — the
 * publishable key cannot, and the signed-in administrator's own session cannot
 * either, because GoTrue does not grant one user authority over another's
 * account. Unlike Storage, there is not even a policy-based alternative to
 * weigh: the capability simply does not exist below this key.
 *
 * WHAT KEEPS IT SAFE:
 *
 *  - `import "server-only"` on line one. A `'use client'` module that reaches
 *    this file, however indirectly, fails the build rather than shipping the
 *    key. There is also a test that walks the import graph and asserts no
 *    client component transitively imports this module, because `server-only`
 *    protects the CLIENT boundary and the test protects the RULE.
 *  - A FACTORY, NOT A MODULE-LEVEL SINGLETON. Nothing is constructed at import
 *    time, so importing this file has no side effect and a missing key is a
 *    clear error on the one operation that needed it rather than a crash on
 *    boot — the same call `lib/server/attachments/storage.ts` makes, for the
 *    same reason.
 *  - The key is read at call time from the environment and never logged,
 *    returned, or embedded in an error message.
 *
 * WHAT THIS CLIENT MUST NEVER BE USED FOR: reading or writing application data.
 * Prisma is the database. This client exists only to administer `auth.users`,
 * and every authorization decision about who may do so is made in
 * `lib/user-provisioning/policy.ts` before it is reached.
 */

/** Thrown when the environment cannot support administering accounts. */
export class AdminClientError extends Error {}

function requireEnv(name: string, value: string | undefined): string {
	if (!value) {
		throw new AdminClientError(
			`${name} is not set. User provisioning needs the Supabase secret key — see CLAUDE.md §5.`,
		);
	}
	return value;
}

/**
 * A fresh admin client.
 *
 * Deliberately NOT cached in a module variable the way the Storage client is.
 * That one is called on every attachment download and the cache is worth
 * something; this one is called a handful of times a year, and a client held
 * open across the lifetime of a serverless instance with the highest-privilege
 * key in the project is a worse trade than constructing an object.
 */
export function createAdminClient(): SupabaseClient {
	const url = requireEnv(
		"NEXT_PUBLIC_SUPABASE_URL",
		process.env.NEXT_PUBLIC_SUPABASE_URL,
	);
	// New Supabase naming first, legacy service-role name as a fallback — the
	// same pair `lib/server/attachments/storage.ts` accepts.
	const key = requireEnv(
		"SUPABASE_SECRET_KEY",
		process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
	);

	return createClient(url, key, {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false,
		},
	});
}
