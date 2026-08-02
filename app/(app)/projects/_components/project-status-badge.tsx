import type { ProjectStatus } from "@prisma/client";

import { PROJECT_STATUS_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * One status colour mapping for the whole app. The label is always rendered:
 * colour is reinforcement, never the only carrier of meaning.
 */
const STATUS_CLASSES: Record<ProjectStatus, string> = {
	ONGOING: "bg-status-ongoing text-status-ongoing-foreground",
	COMPLETED: "bg-status-completed text-status-completed-foreground",
	ARCHIVED:
		"bg-status-archived text-status-archived-foreground ring-1 ring-inset ring-border",
};

export function ProjectStatusBadge({
	status,
	className,
}: {
	status: ProjectStatus;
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
			{PROJECT_STATUS_LABELS[status]}
		</span>
	);
}
