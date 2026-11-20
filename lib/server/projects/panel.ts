"use server";

import "server-only";

import { getProject, getProjectPanel } from "./queries";
import { getProjectActivity } from "./workspace";

/**
 * The details drawer's data, fetched from the client so the drawer opens at
 * once with a skeleton instead of waiting on a page navigation. A read, but a
 * Server Function: it authorizes through `getProjectPanel` → `getCurrentUser()`
 * exactly as the page would, and returns null for anything out of scope.
 */
export async function loadProjectPanel(projectId: string) {
	if (typeof projectId !== "string" || projectId.length > 64) return null;
	return getProjectPanel(projectId);
}

/**
 * One page of a project's activity, for the "See all activity" dialog on the
 * project page. Scoped through `getProject` first (the same check the page
 * makes), so an id the caller cannot open returns nothing rather than its log.
 */
export async function loadProjectActivity(projectId: string, page: number) {
	const empty = { entries: [], count: 0, page: 1 };
	if (typeof projectId !== "string" || projectId.length > 64 || !Number.isInteger(page) || page < 1) return empty;
	if (!(await getProject(projectId))) return empty;
	return getProjectActivity(projectId, String(page));
}
