"use client";

import { Info } from "lucide-react";
import { useSearchParams } from "next/navigation";

import {
	SESSION_ENDED_PARAM,
	sessionEndedMessage,
} from "@/lib/session-boundary";

/**
 * Why a session that existed a moment ago no longer does.
 *
 * The proxy ends a session and redirects here in two cases: the signed-in auth
 * user has no profile row in this system, or their account is not `ACTIVE`.
 * Both are silent otherwise — the person is simply thrown back to a sign-in
 * form mid-task, and the natural conclusion is that the system is broken and
 * that trying the password again will fix it. It will not, and this line is
 * what stops the loop and the support call.
 *
 * The strings and the parameter name live in `lib/session-boundary.ts`, which
 * is pure. Importing them from `lib/supabase/proxy.ts` — where they logically
 * belong — would pull Prisma into this client bundle.
 */
export function SessionNotice() {
	const message = sessionEndedMessage(
		useSearchParams().get(SESSION_ENDED_PARAM),
	);
	if (!message) return null;

	return (
		<div
			role="status"
			className="mb-6 flex items-start gap-2.5 rounded-lg bg-status-returned p-3.5 text-sm leading-relaxed text-status-returned-foreground text-pretty"
		>
			<Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<span>{message}</span>
		</div>
	);
}
