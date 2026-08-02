import type { ReportStatus } from "@prisma/client";

import { REPORT_STATUS_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * One status colour mapping for reports, alongside the project mapping in
 * `project-status-badge.tsx`. Draft shares the neutral surface used for
 * archived projects: both mean "not in play". The label always renders —
 * colour is reinforcement, never the only signal.
 */
const STATUS_CLASSES: Record<ReportStatus, string> = {
	DRAFT: "bg-status-archived text-status-archived-foreground ring-1 ring-inset ring-border",
	SUBMITTED: "bg-status-ongoing text-status-ongoing-foreground",
	RETURNED: "bg-status-returned text-status-returned-foreground",
	APPROVED: "bg-status-completed text-status-completed-foreground",
};

export function ReportStatusBadge({
	status,
	className,
}: {
	status: ReportStatus;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap",
				STATUS_CLASSES[status],
				className,
			)}
		>
			{REPORT_STATUS_LABELS[status]}
		</span>
	);
}

/** Shown when a TWD administrator encoded a report on SLW's behalf. */
export function EncodedOnBehalfBadge({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-full bg-muted px-2 text-xs font-medium whitespace-nowrap text-muted-foreground ring-1 ring-inset ring-border",
				className,
			)}
			title="Encoded by Tanauan Water District on behalf of South Luzon Water"
		>
			Encoded by TWD
		</span>
	);
}
