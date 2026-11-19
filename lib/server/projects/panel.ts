"use server";

import "server-only";

import { getProjectPanel } from "./queries";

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
