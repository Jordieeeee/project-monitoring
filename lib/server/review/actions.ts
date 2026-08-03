"use server";

import "server-only";

import type { ReviewActionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { parseReviewComment, reviewRejectionMessage } from "@/lib/review-rules";
import type { ActionState } from "@/lib/types/forms";

/** A rule violation the reviewer can understand and act on. */
class ReviewError extends Error {
	fieldErrors?: Record<string, string[]>;

	constructor(message: string, fieldErrors?: Record<string, string[]>) {
		super(message);
		this.fieldErrors = fieldErrors;
	}
}

async function clientIp(): Promise<string | null> {
	const headerList = await headers();
	const forwarded = headerList.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || headerList.get("x-real-ip") || null;
}

function toFailure(error: unknown): ActionState {
	if (error instanceof ReviewError) {
		return {
			ok: false,
			formError: error.fieldErrors ? undefined : error.message,
			fieldErrors: error.fieldErrors,
		};
	}
	// Authorization failures and anything unexpected are not the reviewer's to
	// correct — they throw.
	throw error;
}

/**
 * Record the General Manager's decision on a submitted report.
 *
 * Both decisions are the same operation with a different destination, so they
 * share one implementation and therefore one set of guarantees:
 *
 *   Authorization — GM only. Not ADMIN, not a viewer, not the submitter.
 *     Approval is what makes a report TWD's official record; delegating it is a
 *     deliberate decision for the client to make, not a default.
 *   State machine — SUBMITTED → APPROVED or SUBMITTED → RETURNED, nothing else.
 *   Atomicity     — status change, ReviewAction and ActivityLog are written in
 *     one transaction. Either the whole decision is recorded or none of it is.
 *   No double decision — the status change is a conditional update matching
 *     `status = SUBMITTED`. Two reviewers (or one double-click) racing on the
 *     same report block on the row lock; the loser re-evaluates the condition
 *     against the committed row, matches nothing, and rolls back. Exactly one
 *     ReviewAction results.
 *   Content is untouched — no reported field is read into the update. A review
 *     decides a report; it never edits one.
 */
async function decide(
	reportId: string,
	action: ReviewActionType,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "GM");

	const returning = action === "RETURN";
	const parsed = parseReviewComment(formData.get("comments"), {
		required: returning,
	});
	if (!parsed.ok) {
		return { ok: false, fieldErrors: { comments: [parsed.error] } };
	}

	const nextStatus = returning ? "RETURNED" : "APPROVED";
	const ipAddress = await clientIp();

	try {
		await prisma.$transaction(async (tx) => {
			const existing = await tx.progressReport.findUnique({
				where: { id: reportId },
				select: {
					id: true,
					projectId: true,
					period: true,
					status: true,
					actualPercentage: true,
					submittedById: true,
				},
			});
			if (!existing) {
				throw new ReviewError("That report no longer exists.");
			}

			// The ordinary case: the report was already decided, or never
			// submitted. Answered with a message that says where it stands.
			const blocked = reviewRejectionMessage(existing.status);
			if (blocked) throw new ReviewError(blocked);

			// The race case. Conditional on the status still being SUBMITTED, so a
			// concurrent decision on the same row cannot produce a second one.
			const claimed = await tx.progressReport.updateMany({
				where: { id: reportId, status: "SUBMITTED" },
				data: { status: nextStatus },
			});
			if (claimed.count !== 1) {
				throw new ReviewError(
					"This report was decided a moment ago, in another window or by another reviewer. Reload the queue to see where it stands.",
				);
			}

			await tx.reviewAction.create({
				data: {
					reportId,
					action,
					comments: parsed.value,
					actedById: user.id,
				},
			});

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "ProgressReport",
					entityId: reportId,
					action: returning ? "REPORT_RETURNED" : "REPORT_APPROVED",
					details: {
						projectId: existing.projectId,
						period: existing.period,
						status: { from: existing.status, to: nextStatus },
						[PRIMARY_METRIC.name]: existing.actualPercentage.toString(),
						hasComment: parsed.value !== null,
					},
					ipAddress,
				},
			});
		});
	} catch (error) {
		return toFailure(error);
	}

	revalidatePath("/review");
	revalidatePath(`/review/${reportId}`);
	revalidatePath("/reports");
	revalidatePath(`/reports/${reportId}`);

	// A decision is finished business: back to the queue and the next item,
	// never a dead end on the report just decided.
	redirect("/review");
}

/**
 * SUBMITTED → APPROVED. Permanent: nothing in this system edits an approved
 * report. A comment is optional and recorded with the approval when given.
 */
export async function approveReport(
	reportId: string,
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	return decide(reportId, "APPROVE", formData);
}

/**
 * SUBMITTED → RETURNED. The comment is mandatory — it is the message TWD sends
 * to South Luzon Water, and without it the submitter has nothing to act on.
 */
export async function returnReport(
	reportId: string,
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	return decide(reportId, "RETURN", formData);
}
