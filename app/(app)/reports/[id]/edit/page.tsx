import { notFound } from "next/navigation";

import { AccessNotice } from "@/components/access-notice";
import { getReportAttachments } from "@/lib/server/attachments/queries";
import { formatPeriod } from "@/lib/periods";
import { reportValuesFrom } from "@/lib/report-fields";
import { getReport } from "@/lib/server/reports/queries";

import { PageHeader, PageShell } from "../../../_components/page-shell";
import { AttachmentPanel } from "../../_components/attachment-panel";
import { ReportForm } from "../../_components/report-form";

export const metadata = { title: "Edit progress report" };

export default async function EditReportPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const report = await getReport(id);
	if (!report) notFound();

	// Scoped independently of the report read: the panel decides for itself
	// whether this caller may change the evidence set.
	const evidence = await getReportAttachments(id);

	if (!report.canEdit) {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title={
						report.status === "SUBMITTED"
							? "This report is with TWD"
							: report.status === "APPROVED"
								? "This report has been approved"
								: "This report cannot be edited"
					}
					body={
						report.status === "SUBMITTED"
							? "It was submitted for review and can no longer be edited. If TWD needs a change, they will return it with a comment and it will come back to you."
							: report.status === "APPROVED"
								? "Approved reports are part of the permanent record and are never edited."
								: "Your account cannot edit this report."
					}
					backHref={`/reports/${report.id}`}
					backLabel="View the report"
				/>
			</PageShell>
		);
	}

	const isResubmission = report.status === "RETURNED";

	return (
		<PageShell width="narrow">
			<PageHeader
				back={{ href: "/reports", label: "Progress reports" }}
				title={isResubmission ? "Correct and resubmit" : "Progress report"}
				description={`${report.project.name} · ${formatPeriod(report.period)}`}
			/>

			<ReportForm
				context={{
					projectId: report.projectId,
					projectName: report.project.name,
					period: report.period,
					planned: report.planned,
					previousApproved: report.previousApproved,
					encodedOnBehalf: report.user.role === "ADMIN",
					returnComment: report.returnComment,
				}}
				defaultValues={{
					...reportValuesFrom(report),
					isCorrection: report.isCorrection,
					correctionReason: report.correctionReason ?? "",
				}}
				reportId={report.id}
				isResubmission={isResubmission}
				cancelHref={`/reports/${report.id}`}
			/>

			<AttachmentPanel
				reportId={report.id}
				attachments={evidence.attachments}
				canManage={evidence.canManage}
				lockReason={evidence.lockReason}
			/>
		</PageShell>
	);
}
