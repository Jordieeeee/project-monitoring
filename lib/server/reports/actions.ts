"use server";

import "server-only";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { assertRole } from "@/lib/authz";
import { PRIMARY_METRIC } from "@/lib/report-fields";
import { prisma } from "@/lib/prisma";
import type { ActionState } from "@/lib/types/forms";

import { findPreviousApproved, reportScopeFor } from "./lookups";
import { checkAgainstPreviousApproved, parseReportForm } from "./schema";

/** A rule violation the submitter can understand and act on. */
class ReportError extends Error {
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
	if (error instanceof ReportError) {
		return {
			ok: false,
			formError: error.fieldErrors ? undefined : error.message,
			fieldErrors: error.fieldErrors,
		};
	}
	throw error;
}

function text(formData: FormData, key: string): string {
	return String(formData.get(key) ?? "").trim();
}

/**
 * Save a draft or submit a report.
 *
 * One action for both because they share every rule; the clicked button sets
 * `intent`. The submitting side owns a report only while it is DRAFT or
 * RETURNED — nothing here can touch a SUBMITTED or APPROVED row.
 *
 * ADMIN reaches this as the encode-on-behalf-of-SLW fallback (CLAUDE.md §7).
 * The acting administrator is recorded in `submittedById` and in the audit log;
 * the report is shown as encoded by TWD because its submitter belongs to TWD.
 * No impersonation, ever.
 */
export async function saveReport(
	_prevState: ActionState,
	formData: FormData,
): Promise<ActionState> {
	const user = await getCurrentUser();
	assertRole(user, "SLW_SUBMITTER", "ADMIN");

	const submitting = formData.get("intent") === "submit";
	const reportId = text(formData, "reportId") || null;
	const projectId = text(formData, "projectId");
	const period = text(formData, "period");

	const parsed = parseReportForm(formData, { enforceRequired: submitting });
	if (!parsed.ok) {
		return {
			ok: false,
			fieldErrors: parsed.fieldErrors,
			formError: parsed.formErrors[0],
		};
	}

	const ipAddress = await clientIp();
	let savedId = reportId;
	let created = false;

	try {
		const result = await prisma.$transaction(async (tx) => {
			const existing = reportId
				? await tx.progressReport.findFirst({
						// Scoped: a report the caller cannot read is one they cannot edit.
						where: { AND: [{ id: reportId }, reportScopeFor(user)] },
						select: {
							id: true,
							projectId: true,
							period: true,
							status: true,
							submittedBy: { select: { orgId: true } },
						},
					})
				: null;

			if (reportId && !existing) {
				throw new ReportError(
					"That report no longer exists, or it is not yours to edit.",
				);
			}
			if (existing && existing.status !== "DRAFT" && existing.status !== "RETURNED") {
				throw new ReportError(
					"This report has already been submitted to TWD and can no longer be edited.",
				);
			}

			// Project and period are fixed once a report exists.
			const targetProjectId = existing?.projectId ?? projectId;
			const targetPeriod = existing?.period ?? period;

			const project = await tx.project.findUnique({
				where: { id: targetProjectId },
				select: { id: true, status: true },
			});
			if (!project) throw new ReportError("That project no longer exists.");
			if (project.status === "ARCHIVED") {
				throw new ReportError(
					"This project has been archived. Progress reports can no longer be filed against it.",
				);
			}

			const target = await tx.projectTarget.findUnique({
				where: {
					projectId_period: {
						projectId: targetProjectId,
						period: targetPeriod,
					},
				},
				select: { period: true },
			});
			if (!target) {
				throw new ReportError(
					"That period is not part of this project's planned baseline. Choose a period from the list.",
				);
			}

			if (!existing) {
				const clash = await tx.progressReport.findFirst({
					where: { projectId: targetProjectId, period: targetPeriod },
					select: { status: true },
				});
				if (clash) {
					throw new ReportError(
						"A report already exists for this project and period. Open it instead of starting a new one.",
					);
				}
			}

			if (submitting) {
				const previous = await findPreviousApproved(
					tx,
					targetProjectId,
					targetPeriod,
				);
				const backwards = checkAgainstPreviousApproved({
					value: parsed.data.values[PRIMARY_METRIC.name],
					previous,
					isCorrection: parsed.data.isCorrection,
				});
				if (backwards) {
					throw new ReportError(backwards, {
						[PRIMARY_METRIC.name]: [backwards],
					});
				}
			}

			const data = {
				...parsed.data.values,
				isCorrection: parsed.data.isCorrection,
				correctionReason: parsed.data.correctionReason,
			} satisfies Partial<Prisma.ProgressReportUncheckedCreateInput>;

			if (!existing) {
				const report = await tx.progressReport.create({
					data: {
						...data,
						projectId: targetProjectId,
						period: targetPeriod,
						status: submitting ? "SUBMITTED" : "DRAFT",
						submittedById: user.id,
						submittedAt: submitting ? new Date() : null,
					},
					select: { id: true },
				});

				await tx.activityLog.create({
					data: {
						userId: user.id,
						orgId: user.orgId,
						entityType: "ProgressReport",
						entityId: report.id,
						action: submitting ? "REPORT_SUBMITTED" : "REPORT_DRAFTED",
						details: {
							projectId: targetProjectId,
							period: targetPeriod,
							[PRIMARY_METRIC.name]: parsed.data.values[PRIMARY_METRIC.name],
							encodedOnBehalf: user.role === "ADMIN",
						},
						ipAddress,
					},
				});

				return { id: report.id, created: true };
			}

			const wasReturned = existing.status === "RETURNED";
			await tx.progressReport.update({
				where: { id: existing.id },
				data: {
					...data,
					...(submitting
						? {
								status: "SUBMITTED" as const,
								submittedById: user.id,
								submittedAt: new Date(),
							}
						: {}),
				},
			});

			await tx.activityLog.create({
				data: {
					userId: user.id,
					orgId: user.orgId,
					entityType: "ProgressReport",
					entityId: existing.id,
					action: submitting
						? wasReturned
							? "REPORT_RESUBMITTED"
							: "REPORT_SUBMITTED"
						: "REPORT_DRAFT_SAVED",
					details: {
						projectId: targetProjectId,
						period: targetPeriod,
						[PRIMARY_METRIC.name]: parsed.data.values[PRIMARY_METRIC.name],
						encodedOnBehalf: user.role === "ADMIN",
					},
					ipAddress,
				},
			});

			return { id: existing.id, created: false };
		});

		savedId = result.id;
		created = result.created;
	} catch (error) {
		return toFailure(error);
	}

	revalidatePath("/reports");
	revalidatePath(`/reports/${savedId}`);

	// Submitting is terminal for the submitter: show the read-only record.
	if (submitting) redirect(`/reports/${savedId}`);
	// A brand-new draft needs its own URL before further edits can save to it.
	if (created) redirect(`/reports/${savedId}/edit`);

	return { ok: true };
}
