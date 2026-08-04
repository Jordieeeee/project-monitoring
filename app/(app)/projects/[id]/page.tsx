import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercentage, formatPeso } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/periods";
import { getProject, getProjectHistory } from "@/lib/server/projects/queries";

import { LinkButton } from "../../_components/link-button";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { ArchiveProjectDialog } from "../_components/archive-project-dialog";
import { BaselineChart } from "../_components/baseline-chart";
import { ProjectHistory } from "../_components/project-history";
import { ProjectStatusBadge } from "../_components/project-status-badge";

export const metadata = { title: "Project" };

function Metric({
	label,
	value,
	note,
}: {
	label: string;
	value: string;
	note?: string;
}) {
	return (
		<div className="space-y-1">
			<dt className="text-xs tracking-wide text-muted-foreground uppercase">
				{label}
			</dt>
			<dd className="text-lg font-medium tabular-nums">{value}</dd>
			{note && <p className="text-xs text-muted-foreground">{note}</p>}
		</div>
	);
}

export default async function ProjectDetailPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const project = await getProject(id);
	if (!project) notFound();

	const history = await getProjectHistory(project.id);

	const isAdmin = project.user.role === "ADMIN";
	const canEdit = isAdmin && project.canEditDetails;
	const reportCount = project._count.reports;

	return (
		<PageShell width="medium">
			<PageHeader
				back={{ href: "/projects", label: "Project registry" }}
				title={project.name}
				description={`${project.location} · ${project.contractor}`}
				actions={
					<>
						{/* The registry holds the agreement; monitoring holds the record. */}
						<LinkButton href={`/dashboard/${project.id}`} variant="outline">
							Monitoring
						</LinkButton>
						{isAdmin ? (
							<>
								{canEdit && (
									<LinkButton
										href={`/projects/${project.id}/edit`}
										variant="outline"
									>
										Edit
									</LinkButton>
								)}
								{project.status !== "ARCHIVED" && (
									<ArchiveProjectDialog
										projectId={project.id}
										projectName={project.name}
										hasReports={project.hasReports}
									/>
								)}
							</>
						) : null}
					</>
				}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<ProjectStatusBadge status={project.status} />
				{project.datesRevised && (
					<span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
						Schedule revised
					</span>
				)}
				{project.hasReports && (
					<span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
						Baseline locked
					</span>
				)}
			</div>

			<Card>
				<CardHeader>
					<CardTitle>Plan at a glance</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
						<Metric
							label="Contract budget"
							value={formatPeso(project.budget)}
						/>
						<Metric
							label={`Planned to ${formatPeriod(project.currentPeriod)}`}
							value={
								project.plannedToDate
									? formatPercentage(project.plannedToDate.plannedPercentage)
									: "—"
							}
							note={
								project.plannedToDate
									? "Cumulative target for the current period"
									: "The schedule has not started yet"
							}
						/>
						<Metric
							label="Reported actual"
							value={reportCount === 0 ? "—" : `${reportCount} reports`}
							note={
								reportCount === 0
									? "No progress reports filed yet"
									: "Reported progress is shown once reporting is built"
							}
						/>
						<Metric
							label="Target completion"
							value={formatDate(project.targetCompletionDate)}
							note={
								project.originalTargetCompletionDate
									? `Revised from ${formatDate(project.originalTargetCompletionDate)}`
									: undefined
							}
						/>
					</dl>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Project details</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
						<div>
							<dt className="text-xs text-muted-foreground">Location</dt>
							<dd className="text-sm">{project.location}</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Contractor</dt>
							<dd className="text-sm">{project.contractor}</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">Start date</dt>
							<dd className="text-sm">
								{formatDate(project.startDate)}
								{project.originalStartDate && (
									<span className="ml-2 text-xs text-muted-foreground">
										revised from {formatDate(project.originalStartDate)}
									</span>
								)}
							</dd>
						</div>
						<div>
							<dt className="text-xs text-muted-foreground">
								Target completion
							</dt>
							<dd className="text-sm">
								{formatDate(project.targetCompletionDate)}
								{project.originalTargetCompletionDate && (
									<span className="ml-2 text-xs text-muted-foreground">
										revised from{" "}
										{formatDate(project.originalTargetCompletionDate)}
									</span>
								)}
							</dd>
						</div>
						<div className="sm:col-span-2">
							<dt className="text-xs text-muted-foreground">Registered by</dt>
							<dd className="text-sm">
								{project.createdBy.name} · {formatDate(project.createdAt)}
							</dd>
						</div>
					</dl>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Planned baseline</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					{project.targets.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							No baseline has been set for this project.
						</p>
					) : (
						<>
							<BaselineChart
								rows={project.targets.map((target) => ({
									period: target.period,
									plannedPercentage: target.plannedPercentage.toString(),
								}))}
							/>
							<div className="max-h-96 overflow-y-auto rounded-lg border">
								<table className="w-full text-sm">
									<caption className="sr-only">
										Planned cumulative accomplishment per reporting period
									</caption>
									<thead className="sticky top-0 bg-background">
										<tr className="border-b text-left">
											<th
												scope="col"
												className="px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
											>
												Period
											</th>
											<th
												scope="col"
												className="px-3 py-2 text-right text-xs font-medium tracking-wide text-muted-foreground uppercase"
											>
												Planned cumulative
											</th>
										</tr>
									</thead>
									<tbody>
										{project.targets.map((target) => (
											<tr key={target.id} className="border-t">
												<th
													scope="row"
													className="px-3 py-1.5 text-left font-normal"
												>
													{formatPeriod(target.period)}
												</th>
												<td className="px-3 py-1.5 text-right font-mono tabular-nums">
													{formatPercentage(target.plannedPercentage)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						</>
					)}
				</CardContent>
			</Card>

			{project.user.role !== "SLW_SUBMITTER" && (
				<Card>
					<CardHeader>
						<CardTitle>Revision history</CardTitle>
					</CardHeader>
					<CardContent>
						<ProjectHistory entries={history} />
					</CardContent>
				</Card>
			)}
		</PageShell>
	);
}
