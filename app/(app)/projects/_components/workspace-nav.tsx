import Link from "next/link";
import { PROJECT_SECTIONS, projectHref, type ProjectSection } from "@/lib/workspace";
import { cn } from "@/lib/utils";
export function WorkspaceNav({ projectId, active }: { projectId: string; active: ProjectSection; }) {
  return <nav aria-label="Project sections" className="overflow-x-auto border-b pb-3">
    <div className="flex w-max min-w-full gap-2">
      {PROJECT_SECTIONS.map(section => <Link key={section.value} href={projectHref(projectId, section.value)} scroll={false}
        aria-current={active === section.value ? "page" : undefined}
        className={cn("inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          active === section.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-secondary-foreground hover:bg-secondary")}>
        {section.label}
      </Link>)}
    </div>
  </nav>;
}
