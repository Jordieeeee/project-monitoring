import type { ReportStatus } from "@prisma/client";

import { StatusPill, type PillTone } from "@/components/status-pill";
import { REPORT_STATUS_LABELS, REPORT_STATUS_MEANING } from "@/lib/constants";

/**
 * Report status, on the shared pill. Draft takes the neutral surface used for
 * archived projects: both mean "not in play". The label always renders —
 * colour is reinforcement, never the only signal — and the one-line meaning
 * from `REPORT_STATUS_MEANING` rides along as the title, so "Returned" can say
 * what it wants from the reader without anything being opened.
 */
const STATUS_TONES: Record<ReportStatus, PillTone> = {
	DRAFT: "neutral",
	SUBMITTED: "ongoing",
	RETURNED: "returned",
	APPROVED: "completed",
};

export function ReportStatusBadge({
	status,
	className,
}: {
	status: ReportStatus;
	className?: string;
}) {
	return (
		<StatusPill
			tone={STATUS_TONES[status]}
			title={REPORT_STATUS_MEANING[status]}
			className={className}
		>
			{REPORT_STATUS_LABELS[status]}
		</StatusPill>
	);
}

/** Shown when a TWD administrator encoded a report on SLW's behalf. */
export function EncodedOnBehalfBadge({ className }: { className?: string }) {
	return (
		<StatusPill
			tone="quiet"
			title="Encoded by Tanauan Water District on behalf of South Luzon Water"
			className={className}
		>
			Encoded by TWD
		</StatusPill>
	);
}
