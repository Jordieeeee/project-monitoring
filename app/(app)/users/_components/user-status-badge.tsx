import type { UserStatus } from "@prisma/client";

import { StatusPill } from "@/components/status-pill";
import {
	daysSince,
	isInviteStale,
	USER_STATUS_LABELS,
	USER_STATUS_MEANING,
} from "@/lib/user-provisioning/policy";

/**
 * Account status, through the one pill (`components/status-pill.tsx`).
 *
 * Tone choices, and why they are not arbitrary:
 *
 *  - `PENDING_ACTIVATION` → `returned`. It is the amber tone this product
 *    already uses for "somebody has to do something about this", which is
 *    exactly what an outstanding invite is. It is deliberately NOT `ongoing`:
 *    an invited account is not quietly progressing, it is waiting on a person
 *    who may never have seen the email.
 *  - `ACTIVE` → `completed`. The account reached its intended state.
 *  - `DEACTIVATED` → `neutral`. Grey, kept, not shouted about. It is a fact
 *    about the record rather than a problem to fix, and colouring it red would
 *    make an ordinary administrative act look like a fault.
 *
 * 🔴 STATUS IS NEVER BLUE here either (CLAUDE.md §10) — blue is chrome.
 */
const TONES = {
	PENDING_ACTIVATION: "returned",
	ACTIVE: "completed",
	DEACTIVATED: "neutral",
} as const;

export function UserStatusBadge({ status }: { status: UserStatus }) {
	return (
		<StatusPill tone={TONES[status]} title={USER_STATUS_MEANING[status]}>
			{USER_STATUS_LABELS[status]}
		</StatusPill>
	);
}

/**
 * How long an invitation has been outstanding.
 *
 * 🔴 THE POINT OF THIS COMPONENT IS THAT STALE INVITES ARE OTHERWISE INVISIBLE.
 * A `PENDING_ACTIVATION` row looks identical on day one and on day forty, and
 * the commonest way a newly-appointed officer never gets into this system is
 * that their invitation landed in a spam folder and nobody ever noticed the row
 * had stopped moving. Age is the only thing on the screen that can say so.
 *
 * Rendered as words, with the "not chased" state carrying its own pill rather
 * than only a colour.
 */
export function InviteAge({ invitedAt }: { invitedAt: Date | null }) {
	if (!invitedAt) {
		return (
			<span className="text-xs text-muted-foreground">No invitation sent</span>
		);
	}

	const days = daysSince(invitedAt);
	const stale = isInviteStale(invitedAt);

	const phrase =
		days === 0 ? "Invited today" : days === 1 ? "Invited yesterday" : `Invited ${days} days ago`;

	if (!stale) {
		return <span className="text-xs text-muted-foreground">{phrase}</span>;
	}

	return (
		<span className="inline-flex flex-wrap items-center gap-1.5">
			<StatusPill
				tone="overdue"
				title="This invitation has been outstanding long enough that it has probably expired or was never received."
			>
				{phrase}
			</StatusPill>
		</span>
	);
}
