import Link from "next/link";

import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import { formatPeso } from "@/lib/money";
import { formatDate } from "@/lib/periods";
import {
	countProjectsByStatus,
	listProjects,
	visibleStatusesFor,
} from "@/lib/server/projects/queries";

import { LinkButton } from "../_components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "./_components/empty-state";
import { ProjectStatusBadge } from "./_components/project-status-badge";
import { StatusFilter } from "./_components/status-filter";

export const metadata = { title: "Project registry" };

export default async function ProjectsPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string }>;
}) {
	const { status } = await searchParams;
	const { user, projects } = await listProjects({ status });
	const counts = await countProjectsByStatus();

	const isAdmin = user.role === "ADMIN";
	const isReadOnly = user.role !== "ADMIN";
	const registryIsEmpty = counts.ALL === 0;

	return (
		<PageShell>
			<PageHeader
				title="Project registry"
				description={
					isReadOnly
						? "Water infrastructure projects monitored by Tanauan Water District. Your access is read-only."
						: "Water infrastructure projects monitored by Tanauan Water District."
				}
				actions={
					isAdmin ? (
						<LinkButton href="/projects/new">Register project</LinkButton>
					) : null
				}
			/>

			{!registryIsEmpty && (
				<StatusFilter
					statuses={visibleStatusesFor(user.role)}
					active={status ?? "ALL"}
					counts={counts}
				/>
			)}

			{registryIsEmpty ? (
				<EmptyState
					title="No projects registered yet"
					action={
						isAdmin ? (
							<LinkButton href="/projects/new">Register the first project</LinkButton>
						) : null
					}
				>
					<p>
						A project is one contracted work item — a pipe replacement, a
						treatment facility, a batch of service connections — with its
						contractor, budget and schedule.
					</p>
					<p>
						Each project carries a <strong>planned baseline</strong>: the
						cumulative accomplishment expected by the end of every reporting
						period. Progress reports are measured against it, so a project
						cannot be reported on until it is registered here.
					</p>
					{!isAdmin && (
						<p>
							An administrator has not registered any projects yet. They will
							appear here once registered.
						</p>
					)}
				</EmptyState>
			) : projects.length === 0 ? (
				<EmptyState
					title="No projects match this filter"
					action={
						<LinkButton href="/projects" variant="outline">
							Show all projects
						</LinkButton>
					}
				>
					<p>
						There are {counts.ALL} projects in the registry, but none with this
						status.
					</p>
				</EmptyState>
			) : (
				<>
				{/* Registry on a phone. Same records, same order, same status pill. */}
				<RecordCardList label="Every water infrastructure project monitored by Tanauan Water District">
					{projects.map((project) => (
						<RecordCard
							key={project.id}
							title={
								<Link
									href={`/projects/${project.id}`}
									className="rounded-sm underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{project.name}
								</Link>
							}
							subtitle={project.location}
							badges={<ProjectStatusBadge status={project.status} />}
							fields={[
								{
									label: "Contract budget",
									wide: true,
									value: (
										<span className="num font-medium">
											{formatPeso(project.budget)}
										</span>
									),
								},
								{ label: "Contractor", value: project.contractor },
								{
									label: "Target completion",
									value: (
										<span className="num">
											{formatDate(project.targetCompletionDate)}
										</span>
									),
								},
							]}
							note={
								project.originalTargetCompletionDate ? (
									<>
										Target completion revised from{" "}
										<span className="num">
											{formatDate(project.originalTargetCompletionDate)}
										</span>
										.
									</>
								) : undefined
							}
						/>
					))}
				</RecordCardList>

				<DataTable
					caption="Every water infrastructure project monitored by Tanauan Water District, with its contractor, contract budget, target completion date and lifecycle status."
					head={
						<>
							<Th>Project</Th>
							<Th>Contractor</Th>
							<Th align="right">Contract budget</Th>
							<Th>Target completion</Th>
							<Th>Status</Th>
						</>
					}
				>
					{projects.map((project) => (
						<tr
							key={project.id}
							className="border-b transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-muted/40"
						>
							<RowTh className="max-w-sm">
								<Link
									href={`/projects/${project.id}`}
									className="rounded-sm font-medium text-balance underline-offset-4 transition-colors duration-(--duration-fast) hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{project.name}
								</Link>
								<span className="mt-0.5 block text-xs text-muted-foreground">
									{project.location}
								</span>
							</RowTh>
							<Td muted>{project.contractor}</Td>
							<Td align="right" num className="font-medium">
								{formatPeso(project.budget)}
							</Td>
							<Td num>
								{formatDate(project.targetCompletionDate)}
								{project.originalTargetCompletionDate && (
									<span className="mt-0.5 block font-sans text-xs text-muted-foreground">
										Revised from{" "}
										<span className="num">
											{formatDate(project.originalTargetCompletionDate)}
										</span>
									</span>
								)}
							</Td>
							<Td>
								<ProjectStatusBadge status={project.status} />
							</Td>
						</tr>
					))}
				</DataTable>
				</>
			)}
		</PageShell>
	);
}
