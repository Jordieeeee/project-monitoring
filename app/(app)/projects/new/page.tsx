import { getCurrentUser } from "@/lib/auth";
import { createProject } from "@/lib/server/projects/actions";
import { BLANK_PROJECT_FORM } from "@/lib/types/projects";

import { PageHeader, PageShell } from "../../_components/page-shell";
import { AccessNotice } from "@/components/access-notice";
import { ProjectForm } from "../_components/project-form";

export const metadata = { title: "Register project" };

export default async function NewProjectPage() {
	const user = await getCurrentUser();

	if (user.role !== "ADMIN") {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="Only administrators register projects"
					body="Your account can view the registry but not add to it. Ask a TWD administrator to register the project."
				/>
			</PageShell>
		);
	}

	return (
		<PageShell width="narrow">
			<PageHeader
				back={{ href: "/projects", label: "Project registry" }}
				title="Register project"
				description="The planned baseline set here is what every progress report is measured against. It can be changed freely until the first report is filed."
			/>

			<ProjectForm
				action={createProject}
				defaultValues={BLANK_PROJECT_FORM}
				submitLabel="Register project"
				cancelHref="/projects"
			/>
		</PageShell>
	);
}
