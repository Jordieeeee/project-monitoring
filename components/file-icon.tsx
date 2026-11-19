import { File, FileArchive, FileImage, FileSpreadsheet, FileText, Presentation } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * One glyph per file family, as in a file manager, so a list can be scanned by
 * type before it is read. The tinted tile carries the colour; the glyph shape
 * carries the meaning on its own (colour is never the only cue), and the type
 * is also spelled out wherever the file is listed.
 */
const FAMILIES = [
	{ test: (m: string) => m === "application/pdf", Icon: FileText, tone: "bg-status-overdue text-status-overdue-foreground" },
	{ test: (m: string) => m.includes("wordprocessingml") || m === "application/msword", Icon: FileText, tone: "bg-secondary text-primary" },
	{ test: (m: string) => m.includes("spreadsheetml") || m === "application/vnd.ms-excel", Icon: FileSpreadsheet, tone: "bg-status-completed text-status-completed-foreground" },
	{ test: (m: string) => m.includes("presentationml"), Icon: Presentation, tone: "bg-status-returned text-status-returned-foreground" },
	{ test: (m: string) => m.startsWith("image/"), Icon: FileImage, tone: "bg-status-ongoing text-status-ongoing-foreground" },
	{ test: (m: string) => m === "application/zip", Icon: FileArchive, tone: "bg-muted text-muted-foreground" },
];

const BY_EXTENSION: Record<string, string> = {
	pdf: "application/pdf",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	png: "image/png",
	webp: "image/webp",
	zip: "application/zip",
};

/** For a file the browser has not uploaded yet, whose MIME type may be blank. */
export function mimeFromName(name: string): string {
	return BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? "";
}

export function FileIcon({ mimeType, size = "md", className }: { mimeType: string; size?: "sm" | "md" | "lg"; className?: string }) {
	const family = FAMILIES.find((candidate) => candidate.test(mimeType));
	const Icon = family?.Icon ?? File;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-flex shrink-0 items-center justify-center rounded-lg",
				size === "sm" ? "size-8 [&_svg]:size-4" : size === "lg" ? "size-12 [&_svg]:size-6" : "size-10 [&_svg]:size-5",
				family?.tone ?? "bg-muted text-muted-foreground",
				className,
			)}
		>
			<Icon />
		</span>
	);
}
