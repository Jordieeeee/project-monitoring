import type { ReportStatus } from "@prisma/client";

/**
 * Rules for a review decision.
 *
 * Pure: no database, no identity, no authorization — the action authorises,
 * this file decides whether the input and the report's current state permit a
 * decision at all. Client-safe, so the decision form can hold itself to the
 * same comment limit the server enforces (see `lib/report-fields.ts` for the
 * same split on the submission side).
 */

/** The only status a review decision may act on. */
export const REVIEWABLE_STATUS: ReportStatus = "SUBMITTED";

export const MAX_REVIEW_COMMENT = 2000;

export type ParsedComment =
	| { ok: true; value: string | null }
	| { ok: false; error: string };

/**
 * A return comment is mandatory: it is the whole content of the message TWD
 * sends back to South Luzon Water, and the only thing that makes the audit
 * entry mean something. An approval comment is optional — approval needs no
 * justification beyond itself.
 */
export function parseReviewComment(
	raw: unknown,
	{ required }: { required: boolean },
): ParsedComment {
	const trimmed = String(raw ?? "").trim();

	if (trimmed === "") {
		if (required) {
			return {
				ok: false,
				error:
					"Give a reason for returning this report. South Luzon Water sees this comment and needs it to know what to correct.",
			};
		}
		return { ok: true, value: null };
	}

	if (trimmed.length > MAX_REVIEW_COMMENT) {
		return {
			ok: false,
			error: `Comment must be ${MAX_REVIEW_COMMENT} characters or fewer.`,
		};
	}

	return { ok: true, value: trimmed };
}

/**
 * Why a report cannot be decided, or null when it can be. The state machine in
 * this module is exactly SUBMITTED → APPROVED and SUBMITTED → RETURNED;
 * everything else is refused with a message that says where the report stands.
 */
export function reviewRejectionMessage(status: ReportStatus): string | null {
	switch (status) {
		case "SUBMITTED":
			return null;
		case "DRAFT":
			return "This report has not been submitted to TWD yet, so there is nothing to decide.";
		case "RETURNED":
			return "This report has already been returned to South Luzon Water. It comes back for review once they resubmit it.";
		case "APPROVED":
			return "This report has already been approved. Approved reports are part of TWD's official record and cannot be changed.";
	}
}
