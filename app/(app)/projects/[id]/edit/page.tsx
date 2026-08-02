import { notFound } from "next/navigation";

import { toDateInputValue } from "@/lib/periods";
import { updateProject } from "@/lib/server/projects/actions";
import { getProject } from "@/lib/server/projects/queries";
import type { ProjectFormValues } from "@/lib/types/projects";

import { PageHeader, PageShell } from "../../../_components/page-shell";
import { AccessNotice } from "@/components/access-notice";
import { ProjectForm } from "../../_components/project-form";

export const metadata = { title: "Edit project" };

export default async function EditProjectPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const project = await getProject(id);
	if (!project) notFound();

	if (project.user.role !== "ADMIN") {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="Only administrators edit projects"
					body="Your account has read access to this project. Ask a TWD administrator to make changes."
					backHref={`/projects/${project.id}`}
					backLabel="Back to project"
				/>
			</PageShell>
		);
	}

	if (project.status === "ARCHIVED") {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="This project is archived"
					body="Archived projects are kept as a permanent record and cannot be edited. Nothing about them can change."
					backHref={`/projects/${project.id}`}
					backLabel="Back to project"
				/>
			</PageShell>
		);
	}

	const baselineLocked = !project.canEditBaseline;

	const defaultValues: ProjectFormValues = {
		name: project.name,
		location: project.location,
		contractor: project.contractor,
		budget: project.budget.toString(),
		startDate: toDateInputValue(project.startDate),
		targetCompletionDate: toDateInputValue(project.targetCompletionDate),
		baseline: project.targets.map((target) => ({
			period: target.period,
			plannedPercentage: target.plannedPercentage.toString(),
		})),
	};

	return (
		<PageShell width="narrow">
			<PageHeader
				back={{ href: `/projects/${project.id}`, label: project.name }}
				title="Edit project"
				description={
					baselineLocked
						? "Progress reports have been filed. Details, budget and dates can still be corrected or revised; the planned baseline is locked."
						: "No progress report references this project yet, so everything including the baseline can be changed."
				}
			/>

			<ProjectForm
				action={updateProject.bind(null, project.id)}
				defaultValues={defaultValues}
				submitLabel="Save changes"
				cancelHref={`/projects/${project.id}`}
				baselineLocked={baselineLocked}
				originalStartDate={
					project.originalStartDate
						? toDateInputValue(project.originalStartDate)
						: null
				}
				originalTargetCompletionDate={
					project.originalTargetCompletionDate
						? toDateInputValue(project.originalTargetCompletionDate)
						: null
				}
			/>
		</PageShell>
	);
}
