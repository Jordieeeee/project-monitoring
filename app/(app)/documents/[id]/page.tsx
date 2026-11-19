import { notFound, redirect } from "next/navigation";

import { getDocument } from "@/lib/server/documents/queries";

/**
 * Old file links (`/documents/<id>`) — from bookmarks, audit notes and the
 * historical record screens — now redirect to the file under its project.
 * `getDocument` authorizes the reader exactly as the file page does.
 */
export default async function LegacyDocumentPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const doc = await getDocument(id);
	if (!doc) notFound();
	redirect(`/projects/${encodeURIComponent(doc.project.id)}/files/${encodeURIComponent(id)}`);
}
