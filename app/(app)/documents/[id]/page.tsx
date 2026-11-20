import { notFound, redirect } from "next/navigation";

import { getDocument } from "@/lib/server/documents/queries";
import { projectHref } from "@/lib/workspace";

/**
 * Old file links (`/documents/<id>`) — from bookmarks, audit notes and the
 * historical record screens — redirect to the file's project drawer (the file
 * page was removed 2026-11-20). `getDocument` authorizes the reader.
 */
export default async function LegacyDocumentPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const doc = await getDocument(id);
	if (!doc) notFound();
	redirect(projectHref(doc.project.id));
}
