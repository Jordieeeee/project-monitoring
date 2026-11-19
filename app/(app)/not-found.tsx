import { LinkButton } from "@/components/link-button";

/**
 * A record that does not exist, or no longer does (a deleted file, an old
 * link). Rendered inside the app shell so the navigation is still there; the
 * framework's default was an unbranded "404 | This page could not be found."
 */
export default function WorkspaceNotFound() {
	return (
		<div className="mx-auto max-w-xl space-y-4 px-4 py-12">
			<h1 className="text-2xl font-semibold tracking-tight">This page is not here</h1>
			<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
				The project or file may have been moved to trash, or the link may be incomplete. Find it from Projects, or ask an administrator to restore it.
			</p>
			<div className="flex flex-wrap items-center gap-3">
				<LinkButton href="/projects">Go to Projects</LinkButton>
				<LinkButton variant="outline" href="/dashboard">Back to dashboard</LinkButton>
			</div>
		</div>
	);
}
