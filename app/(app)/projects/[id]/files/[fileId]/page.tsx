import { redirect } from "next/navigation";

import { projectHref } from "@/lib/workspace";

/*
  The file page ("Details & versions") was removed on 2026-11-20 (the user's
  call). Files are viewed, downloaded, replaced, renamed and deleted from the
  project drawer; old links and bookmarks to a file land on its project's
  drawer instead of a 404. The drawer authorizes the reader itself.
*/
export default async function RetiredFilePage({ params }: { params: Promise<{ id: string; fileId: string }> }) {
	const { id } = await params;
	redirect(projectHref(id));
}
