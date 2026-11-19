import {
	FileArchive,
	Presentation,
	File as FileIcon,
	FileImage,
	FileSpreadsheet,
	FileText,
} from "lucide-react";
import type { ReactNode } from "react";
import { AnchorButton } from "@/components/link-button";

import {
	formatFileSize,
	kindFor,
	typeLabelFor,
	type AttachmentKind,
} from "@/lib/attachments";
import { formatDate } from "@/lib/periods";
import type { AttachmentItem } from "@/lib/server/attachments/queries";
import { cn } from "@/lib/utils";

/**
 * The evidence behind a report, on every screen that shows one.
 *
 * A plain component, not a client one: the report record, the review screen and
 * the submitter's upload panel all render the same list, so the General Manager
 * and the submitter are looking at the identical thing. Only `AttachmentItem`
 * crosses into it — never a storage path.
 *
 * The icon is scanning help only. The type is always stated in words next to
 * it, and the filename is always the accessible name of the link.
 */
const KIND_ICONS: Record<AttachmentKind, typeof FileIcon> = {
	pdf: FileText,
	image: FileImage,
	spreadsheet: FileSpreadsheet,
	document: FileIcon,
	presentation: Presentation,
	archive: FileArchive,
};

export function AttachmentList({
	attachments,
	action,
	emptyMessage,
}: {
	attachments: AttachmentItem[];
	/** Per-row control, e.g. a remove button. Omitted on locked screens. */
	action?: (attachment: AttachmentItem) => ReactNode;
	emptyMessage: string;
}) {
	if (attachments.length === 0) {
		return (
			<p className="text-sm text-muted-foreground text-pretty">{emptyMessage}</p>
		);
	}

	return (
		<ul className="divide-y rounded-xl border bg-card">
			{attachments.map((attachment) => {
				const Icon = KIND_ICONS[kindFor(attachment.mimeType)];
				return (
					<li
						key={attachment.id}
						className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors duration-(--duration-fast) hover:bg-muted/40"
					>
						<Icon
							aria-hidden="true"
							className="size-5 shrink-0 text-muted-foreground"
						/>
						<div className="min-w-0 flex-1">
							{/*
							  A normal link to the route handler, which authorizes and then
							  redirects to a short-lived signed URL. Opening it in a new tab
							  is what keeps the reviewer's place on the decision screen.
							*/}
							<a
								href={`/attachments/${attachment.id}`}
								target="_blank"
								rel="noopener noreferrer"
								className={cn(
									"block truncate rounded-sm text-sm font-medium underline-offset-4",
									"hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
								)}
							>
								{attachment.filename}
								<span className="sr-only"> (opens in a new tab)</span>
							</a>
							<p className="mt-0.5 text-xs text-muted-foreground">
								{typeLabelFor(attachment.mimeType)} ·{" "}
								<span className="num">
									{formatFileSize(attachment.fileSize)}
								</span>{" "}
								· {attachment.uploadedByName} ({attachment.uploadedByOrg}) ·{" "}
								<span className="num">
									{formatDate(attachment.uploadedAt)}
								</span>
							</p>
						</div>
						<AnchorButton href={`/attachments/${attachment.id}`} target="_blank" rel="noopener noreferrer" variant="outline" size="sm">
							Open file<span className="sr-only"> {attachment.filename} (opens in a new tab)</span>
						</AnchorButton>
						{action?.(attachment)}
					</li>
				);
			})}
		</ul>
	);
}
