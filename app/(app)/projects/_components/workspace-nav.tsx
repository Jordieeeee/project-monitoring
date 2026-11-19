import Link from "next/link";
import { PROJECT_SECTIONS, projectHref, type ProjectSection } from "@/lib/workspace";
import { cn } from "@/lib/utils";

/*
  Tabs read as TABS (2026-11-19): an underline on a shared baseline, not three
  bordered buttons. As buttons, the selected tab was a filled navy block of the
  same weight as the page's primary action, and the two competed for the eye;
  the unselected tabs looked like secondary actions rather than places.
  A count rides on a tab when knowing it saves a click ("Documents 3").
*/
export function WorkspaceNav({
	projectId,
	active,
	counts = {},
}: {
	projectId: string;
	active: ProjectSection;
	counts?: Partial<Record<ProjectSection, number>>;
}) {
	return (
		<nav aria-label="Project sections" className="-mx-1 overflow-x-auto border-b">
			<ul className="flex w-max min-w-full gap-1 px-1">
				{PROJECT_SECTIONS.map((section) => {
					const selected = active === section.value;
					const count = counts[section.value];
					return (
						<li key={section.value}>
							<Link
								href={projectHref(projectId, section.value)}
								scroll={false}
								aria-current={selected ? "page" : undefined}
								className={cn(
									"relative -mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors duration-(--duration-fast)",
									"rounded-t-md focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring",
									selected
										? "border-primary text-foreground"
										: "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
								)}
							>
								{section.label}
								{count !== undefined && (
									<span className={cn("num rounded-full px-1.5 py-px text-xs", selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
										{count}
									</span>
								)}
							</Link>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
