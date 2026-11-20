"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";

export const PROJECTS_PATH = "/projects";

/**
 * Opens a project's details drawer (`/projects?project=<id>`).
 *
 * PERFORMANCE (2026-11-20). The drawer is a client component that loads its
 * own contents (`loadProjectPanel`), so changing `?project=` needs nothing from
 * the server. A plain `<Link>` still made it a server navigation: every open
 * re-ran the Projects page (the card query over every document) only to
 * render the same grid again, and every card and recent-project link
 * prefetched that page. When the reader is already on Projects, a plain left
 * click now writes the URL with `history.pushState`, which Next folds into the
 * router — `useSearchParams` updates, the drawer opens, Back closes it — and
 * the server is asked only for the drawer's data.
 *
 * The URL keeps whatever the reader is looking at (search, Archive view,
 * date range, page) and only adds `project`, so closing the drawer returns to
 * the same grid. Anywhere else (the sidebar on the Dashboard) it is an
 * ordinary navigation. Middle-click, ⌘/Ctrl-click and "open in new tab" still
 * use the real `href`.
 */
export function ProjectDrawerLink({ projectId, href, onClick, ...props }: Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & { projectId: string; href: string }) {
	function open(event: MouseEvent<HTMLAnchorElement>) {
		onClick?.(event);
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (window.location.pathname !== PROJECTS_PATH) return;
		event.preventDefault();
		const params = new URLSearchParams(window.location.search);
		if (params.get("project") === projectId) return;
		params.set("project", projectId);
		window.history.pushState(null, "", `${PROJECTS_PATH}?${params}`);
	}
	return <Link href={href} prefetch={false} scroll={false} onClick={open} {...props} />;
}

/** Closes the drawer in place: removes `project` from the URL without a server round trip. */
export function closeProjectDrawer() {
	const params = new URLSearchParams(window.location.search);
	if (!params.has("project")) return;
	params.delete("project");
	window.history.replaceState(null, "", params.size ? `${window.location.pathname}?${params}` : window.location.pathname);
}
