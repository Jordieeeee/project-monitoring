"use client";

import { Info } from "lucide-react";

import type { InviteConflict } from "@/lib/types/users";

/**
 * What to do when the address is already taken.
 *
 * 🔴 FOUR DIFFERENT SENTENCES, BECAUSE THERE ARE FOUR DIFFERENT NEXT STEPS.
 * The lazy version of this screen says "that email is already in use" and
 * stops, which leaves an administrator with no way to tell "I already did this
 * yesterday" from "this person left and was switched off" from "Supabase has a
 * leftover account nobody can see". Those need a resend, a reactivation, and a
 * human in the Supabase dashboard respectively.
 *
 * It is `role="status"` rather than `role="alert"`: nothing is broken, and the
 * administrator's request was understood — the answer is just "not that way".
 * `FormAlert` is reserved for actual failures, in the destructive tone.
 */
function detail(conflict: InviteConflict): { heading: string; body: string } {
	const who = conflict.name ? `${conflict.name} (${conflict.email})` : conflict.email;

	switch (conflict.kind) {
		case "already_invited": {
			const when = conflict.invitedAt
				? new Date(conflict.invitedAt).toLocaleDateString("en-GB", {
						day: "numeric",
						month: "short",
						year: "numeric",
					})
				: null;
			return {
				heading: "This account has already been invited.",
				body: when
					? `${who} was invited on ${when} and has not set a password yet. Close this dialog and resend the invitation from their row rather than inviting the address again — a second invitation would cancel the first link.`
					: `${who} has already been invited and has not set a password yet. Close this dialog and resend the invitation from their row.`,
			};
		}
		case "already_active":
			return {
				heading: "This account already exists.",
				body: `${who} already has an active account and can sign in. If they cannot, they should use “Forgot password?” on the sign-in screen — an administrator cannot set a password for them.`,
			};
		case "deactivated":
			return {
				heading: "This account exists but was deactivated.",
				body: `${who} was switched off rather than removed, and their reports and decisions are still attached to that account. Reactivate it from their row instead of inviting the address again — a second account would split one person's history in two.`,
			};
		case "auth_orphan":
			return {
				heading: "Supabase already holds this address.",
				body: `${conflict.email} exists in Supabase Auth but has no account in this system — usually a sign-up created by hand in the dashboard, or the remains of an invitation that failed halfway. It cannot be invited or reactivated from here. Ask whoever administers the Supabase project to check that auth user before trying again.`,
			};
	}
}

export function ConflictNotice({ conflict }: { conflict: InviteConflict }) {
	const { heading, body } = detail(conflict);

	return (
		<div
			role="status"
			className="flex items-start gap-2.5 rounded-lg bg-status-returned p-3.5 text-sm text-status-returned-foreground"
		>
			<Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<div className="space-y-1">
				<p className="font-medium text-pretty">{heading}</p>
				<p className="leading-relaxed text-pretty">{body}</p>
			</div>
		</div>
	);
}
