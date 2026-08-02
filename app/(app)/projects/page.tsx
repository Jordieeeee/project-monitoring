import Link from "next/link";

import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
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
				<div className="overflow-x-auto rounded-xl border">
					<Table>
						<TableHeader>
							<TableRow className="bg-muted/40 hover:bg-muted/40">
								<TableHead className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
									Project
								</TableHead>
								<TableHead className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
									Contractor
								</TableHead>
								<TableHead className="text-right text-xs font-medium tracking-wide text-muted-foreground uppercase">
									Contract budget
								</TableHead>
								<TableHead className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
									Target completion
								</TableHead>
								<TableHead className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
									Status
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{projects.map((project) => (
								<TableRow key={project.id} className="hover:bg-muted/30">
									<TableCell className="max-w-sm py-3">
										<Link
											href={`/projects/${project.id}`}
											className="rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
										>
											{project.name}
										</Link>
										<div className="text-xs text-muted-foreground">
											{project.location}
										</div>
									</TableCell>
									<TableCell className="py-3 text-muted-foreground">
										{project.contractor}
									</TableCell>
									<TableCell className="py-3 text-right font-mono tabular-nums">
										{formatPeso(project.budget)}
									</TableCell>
									<TableCell className="py-3 whitespace-nowrap">
										{formatDate(project.targetCompletionDate)}
										{project.originalTargetCompletionDate && (
											<div className="text-xs text-muted-foreground">
												Revised from{" "}
												{formatDate(project.originalTargetCompletionDate)}
											</div>
										)}
									</TableCell>
									<TableCell className="py-3">
										<ProjectStatusBadge status={project.status} />
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}
		</PageShell>
	);
}
