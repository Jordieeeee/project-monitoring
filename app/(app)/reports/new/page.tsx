import Link from "next/link";

import { AccessNotice } from "@/components/access-notice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPeriod } from "@/lib/periods";
import { BLANK_REPORT_VALUES, PRIMARY_METRIC } from "@/lib/report-fields";
import {
	canSubmitReports,
	getNewReportContext,
} from "@/lib/server/reports/queries";
import { cn } from "@/lib/utils";

import { PageHeader, PageShell } from "../../_components/page-shell";
import { EmptyState } from "../../projects/_components/empty-state";
import { ReportForm } from "../_components/report-form";

export const metadata = { title: "New progress report" };

/**
 * Project and period are chosen with links, not client state: the choice lives
 * in the URL, so a half-finished selection survives a refresh and the whole
 * screen works without JavaScript up to the point of typing.
 */
export default async function NewReportPage({
	searchParams,
}: {
	searchParams: Promise<{ projectId?: string; period?: string }>;
}) {
	const { projectId, period } = await searchParams;
	const context = await getNewReportContext({ projectId, period });

	if (!canSubmitReports(context.user.role)) {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="This account cannot file progress reports"
					body="Reports are filed by South Luzon Water, or by a TWD administrator on their behalf."
					backHref="/dashboard"
					backLabel="Back to dashboard"
				/>
			</PageShell>
		);
	}

	const isAdmin = context.user.role === "ADMIN";

	return (
		<PageShell width="narrow">
			<PageHeader
				back={{ href: "/reports", label: "Progress reports" }}
				title="New progress report"
				description="One report per project per reporting period."
			/>

			{context.projects.length === 0 ? (
				<EmptyState title="No projects to report on">
					<p>
						A progress report is filed against a registered project. None are
						available yet.
					</p>
				</EmptyState>
			) : (
				<>
					<Card>
						<CardHeader>
							<CardTitle>1. Project</CardTitle>
						</CardHeader>
						<CardContent>
							<ul className="flex flex-wrap gap-2">
								{context.projects.map((candidate) => {
									const selected = candidate.id === context.project?.id;
									return (
										<li key={candidate.id}>
											<Link
												href={`/reports/new?projectId=${candidate.id}`}
												aria-current={selected ? "true" : undefined}
												className={cn(
													"inline-flex flex-col rounded-lg border px-3 py-2 text-sm transition-colors",
													"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
													selected
														? "border-foreground/40 bg-muted font-medium"
														: "hover:bg-muted/50",
												)}
											>
												{candidate.name}
												<span className="text-xs font-normal text-muted-foreground">
													{candidate.openCount} period
													{candidate.openCount === 1 ? "" : "s"} open
												</span>
											</Link>
										</li>
									);
								})}
							</ul>
						</CardContent>
					</Card>

					{context.project && (
						<Card>
							<CardHeader>
								<CardTitle>2. Reporting period</CardTitle>
							</CardHeader>
							<CardContent>
								{context.openPeriods.length === 0 ? (
									<p className="text-sm text-muted-foreground">
										Every period in this project&rsquo;s baseline already has a
										report.
									</p>
								) : (
									<ul className="flex flex-wrap gap-2">
										{context.openPeriods.map((open) => {
											const selected = open.period === context.period;
											return (
												<li key={open.period}>
													<Link
														href={`/reports/new?projectId=${context.project?.id}&period=${open.period}`}
														aria-current={selected ? "true" : undefined}
														className={cn(
															"inline-flex flex-col rounded-lg border px-3 py-2 text-sm transition-colors",
															"focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
															selected
																? "border-foreground/40 bg-muted font-medium"
																: "hover:bg-muted/50",
														)}
													>
														{formatPeriod(open.period)}
														<span className="text-xs font-normal text-muted-foreground">
															{open.isFuture
																? "Not yet started"
																: `Planned ${open.planned}${PRIMARY_METRIC.unit}`}
														</span>
													</Link>
												</li>
											);
										})}
									</ul>
								)}
							</CardContent>
						</Card>
					)}

					{context.project && context.period ? (
						<>
							{/*
							  Uploads need a report to attach to, and a brand-new report has
							  no id until it is saved. Saving the draft redirects to the edit
							  screen, where the panel is. Saying so up front beats a disabled
							  control the submitter has to work out for themselves.
							*/}
							<p className="rounded-lg border border-dashed bg-muted/20 px-4 py-3 text-sm text-muted-foreground text-pretty">
								Supporting files are attached after the first save. Fill this in,
								press <span className="font-medium">Save draft</span>, and the
								upload panel appears beneath the form.
							</p>
							<ReportForm
							context={{
								projectId: context.project.id,
								projectName: context.project.name,
								period: context.period,
								planned: context.planned,
								previousApproved: context.previousApproved,
								encodedOnBehalf: isAdmin,
								returnComment: null,
							}}
							defaultValues={{
								...BLANK_REPORT_VALUES,
								isCorrection: false,
								correctionReason: "",
							}}
								reportId={null}
								isResubmission={false}
								cancelHref="/reports"
							/>
						</>
					) : (
						<p className="text-sm text-muted-foreground">
							Choose a project and a period to start the report.
						</p>
					)}
				</>
			)}
		</PageShell>
	);
}
