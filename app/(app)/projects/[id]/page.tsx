import { notFound } from "next/navigation";

import { StatusPill } from "@/components/status-pill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPercentage, formatPeso } from "@/lib/money";
import {
	canArchiveProject,
	canRestoreProject,
} from "@/lib/project-lifecycle";
import { formatDate, formatPeriod } from "@/lib/periods";
import { getProject, getProjectHistory } from "@/lib/server/projects/queries";

import { LinkButton } from "@/components/link-button";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { ArchiveProjectDialog } from "../_components/archive-project-dialog";
import { BaselineChart } from "../_components/baseline-chart";
import { ProjectHistory } from "../_components/project-history";
import { ProjectStatusBadge } from "../_components/project-status-badge";
import { RestoreProjectDialog } from "../_components/restore-project-dialog";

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
		<div className="space-y-1.5">
			<dt className="eyebrow">{label}</dt>
			<dd className="num text-xl leading-none font-semibold">{value}</dd>
			{note && (
				<p className="text-xs leading-normal text-muted-foreground text-pretty">
					{note}
				</p>
			)}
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
	/*
	  Archiving and restoring are NOT the same right as editing. Editing a
	  baseline changes what a report is measured against; archiving only decides
	  whether the project is in front of anyone today, and it is reversible.
	  Both predicates come from `lib/project-lifecycle.ts` — there is no literal
	  role comparison for them here or anywhere else.
	*/
	const lifecycle = { role: project.user.role, status: project.status };
	const showArchive = canArchiveProject(lifecycle);
	const showRestore = canRestoreProject(lifecycle);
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
						{canEdit && (
							<LinkButton
								href={`/projects/${project.id}/edit`}
								variant="outline"
							>
								Edit
							</LinkButton>
						)}
						{showArchive && (
							<ArchiveProjectDialog
								projectId={project.id}
								projectName={project.name}
								hasReports={project.hasReports}
								variant="destructive"
							/>
						)}
						{showRestore && (
							<RestoreProjectDialog
								projectId={project.id}
								projectName={project.name}
							/>
						)}
					</>
				}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<ProjectStatusBadge status={project.status} />
				{project.datesRevised && (
					<StatusPill
						tone="quiet"
						title="The start or target completion date has been changed since registration; the original is kept on the record"
					>
						Schedule revised
					</StatusPill>
				)}
				{project.hasReports && (
					<StatusPill
						tone="quiet"
						title="Progress reports have been filed against this baseline, so it can no longer be edited"
					>
						Baseline locked
					</StatusPill>
				)}
			</div>

			<Card>
				<CardHeader>
					<CardTitle>Plan at a glance</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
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
					<dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
						<div>
							<dt className="eyebrow">Location</dt>
							<dd className="mt-1 text-sm">{project.location}</dd>
						</div>
						<div>
							<dt className="eyebrow">Contractor</dt>
							<dd className="mt-1 text-sm">{project.contractor}</dd>
						</div>
						<div>
							<dt className="eyebrow">Start date</dt>
							<dd className="mt-1 text-sm">
								{formatDate(project.startDate)}
								{project.originalStartDate && (
									<span className="ml-2 text-xs text-muted-foreground">
										revised from {formatDate(project.originalStartDate)}
									</span>
								)}
							</dd>
						</div>
						<div>
							<dt className="eyebrow">Target completion</dt>
							<dd className="mt-1 text-sm">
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
							<dt className="eyebrow">Registered by</dt>
							<dd className="mt-1 text-sm">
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
												className="eyebrow px-3 py-2"
											>
												Period
											</th>
											<th
												scope="col"
												className="eyebrow px-3 py-2 text-right"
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
												<td className="num px-3 py-1.5 text-right">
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
