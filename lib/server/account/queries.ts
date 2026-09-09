import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase/server";

/**
 * Reads for the account screen. Every one is scoped to the caller and to
 * nobody else, which is what makes this feature add no authorization surface:
 * there is no id parameter to tamper with, and no role that widens the result.
 */

export type AccountRecord = {
	name: string;
	role: string;
	orgName: string;
	/**
	 * 🔴 THE ADDRESS THIS PERSON ACTUALLY SIGNS IN WITH, taken from the Supabase
	 * session — NOT `users.email`.
	 *
	 * The two disagree on every seeded account in this deployment (CLAUDE.md §4:
	 * `admin@twd.test` in `public.users` against `admin@tanauanwd.gov.ph` in
	 * `auth.users`), and `getCurrentUser()` never notices because it joins on the
	 * id. A profile that printed the profile column would show an address that
	 * cannot sign in, and the person who tried it would conclude the system is
	 * broken. `supabase.auth.getUser()` returns the caller's own authenticated
	 * identity, so this needs no admin key and can only ever be the reader's own.
	 *
	 * `null` if the auth lookup fails — the screen says so rather than guessing.
	 */
	signInEmail: string | null;
	/** From the auth record, for the same reason. `null` if unavailable. */
	lastSignInAt: Date | null;
	invitedAt: Date | null;
	/** Who issued this account. Accounts are issued, and by whom is part of the record. */
	invitedByName: string | null;
	activatedAt: Date | null;
	createdAt: Date;
};

export async function getAccountRecord(): Promise<AccountRecord> {
	const user = await getCurrentUser();

	/*
	  A second `getUser()` beyond the one inside `getCurrentUser()`. It is a
	  round trip to the auth server, and it is worth it here: this is a
	  low-traffic screen, and the alternative is either reading `auth.users`
	  through Prisma — a write-adjacent dependency on GoTrue's schema for a
	  display string — or printing the profile column, which is wrong.
	*/
	const supabase = await createClient();
	const {
		data: { user: authUser },
	} = await supabase.auth.getUser();

	const invitedBy = user.invitedById
		? await prisma.user.findUnique({
				where: { id: user.invitedById },
				select: { name: true },
			})
		: null;

	return {
		name: user.name,
		role: user.role,
		orgName: user.org.name,
		signInEmail: authUser?.email ?? null,
		lastSignInAt: authUser?.last_sign_in_at
			? new Date(authUser.last_sign_in_at)
			: null,
		invitedAt: user.invitedAt,
		invitedByName: invitedBy?.name ?? null,
		activatedAt: user.activatedAt,
		createdAt: user.createdAt,
	};
}

export type ActivityEntry = {
	id: string;
	action: string;
	entityType: string;
	createdAt: Date;
};

/**
 * What this person has done, newest first.
 *
 * §7.4 already writes an `ActivityLog` row in the same transaction as every
 * state change; this is the first screen that shows those rows to the person
 * they name. Scoped to `userId = the caller`, so it reveals nothing that is not
 * already the reader's own act — including rows whose ENTITY belongs to someone
 * else, such as an invitation an administrator issued, where the target is in
 * `entityId` and the actor is the reader.
 */
export async function getMyActivity(limit = 20): Promise<ActivityEntry[]> {
	const user = await getCurrentUser();

	return prisma.activityLog.findMany({
		where: { userId: user.id },
		orderBy: { createdAt: "desc" },
		take: limit,
		select: { id: true, action: true, entityType: true, createdAt: true },
	});
}
