import Link from "next/link";

import type { ProjectMonitoring } from "@/lib/server/dashboard/queries";
import { REPORT_FIELD_MAP } from "@/lib/report-fields";

/**
 * Problems SLW reported, readable without opening a single report.
 *
 * Only from approved reports — an issue raised in a submission the General
 * Manager has not accepted is not yet part of the record. Newest first, because
 * a GM scanning for trouble reads downwards and stops.
 */
export function IssuesLog({ issues }: { issues: ProjectMonitoring["issues"] }) {
	if (issues.length === 0) {
		return (
			<p className="text-sm text-muted-foreground text-pretty">
				No {REPORT_FIELD_MAP.issues.label.toLowerCase()} were recorded on any
				approved report for this project.
			</p>
		);
	}

	return (
		<ul className="space-y-5">
			{issues.map((issue) => (
				<li
					key={issue.period}
					className="space-y-1.5 border-l-2 border-border pl-3.5"
				>
					<div className="flex flex-wrap items-center gap-2">
						<span className="num text-xs font-medium">{issue.label}</span>
						{issue.reportId && (
							<Link
								href={`/reports/${issue.reportId}`}
								className="rounded-sm text-xs text-muted-foreground underline-offset-4 transition-colors duration-(--duration-fast) hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
							>
								open report
								<span className="sr-only"> for {issue.label}</span>
							</Link>
						)}
					</div>
					<p className="text-sm leading-relaxed whitespace-pre-line text-pretty">
						{issue.text}
					</p>
				</li>
			))}
		</ul>
	);
}
