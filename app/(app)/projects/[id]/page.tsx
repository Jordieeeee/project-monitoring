import { redirect } from "next/navigation";

import { projectHref } from "@/lib/workspace";

/*
  The separate project page was merged into the project drawer on 2026-11-20
  (the user's call): it repeated the drawer's description, facts and file list,
  and its three own features — editing the description, Mark as completed /
  Reopen, and the activity log — now live in the drawer. Old links, bookmarks
  and `?tab=activity` URLs land on the drawer instead. The drawer does its own
  authorization and shows "Project not found" for anything out of scope.
*/
export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	redirect(projectHref(id));
}
