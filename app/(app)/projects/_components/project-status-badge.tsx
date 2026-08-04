import type { ProjectStatus } from "@prisma/client";

import { StatusPill, type PillTone } from "@/components/status-pill";
import { PROJECT_STATUS_LABELS } from "@/lib/constants";

/**
 * Project lifecycle, on the shared pill. The label is always rendered: colour
 * is reinforcement, never the only carrier of meaning.
 */
const STATUS_TONES: Record<ProjectStatus, PillTone> = {
	ONGOING: "ongoing",
	COMPLETED: "completed",
	ARCHIVED: "neutral",
};

export function ProjectStatusBadge({
	status,
	className,
}: {
	status: ProjectStatus;
	className?: string;
}) {
	return (
		<StatusPill tone={STATUS_TONES[status]} className={className}>
			{PROJECT_STATUS_LABELS[status]}
		</StatusPill>
	);
}
