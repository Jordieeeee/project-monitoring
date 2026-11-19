import { notFound } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { listUploadTargets } from "@/lib/server/documents/queries";

import { PageHeader, PageShell } from "../../_components/page-shell";
import { NewProjectForm } from "./_components/new-project-form";
import { isInternalRole } from "@/lib/internal-access";

export const metadata = { title: "New project" };

/**
 * NEW PROJECT (2026-11-19): title, optional description, files. Creating the
 * project and sending the files are separate steps on purpose — the project is
 * saved first, the person lands on Projects with it already listed, and the
 * files continue in the upload tray with real progress.
 */
export default async function NewProjectPage() {
	const user = await getCurrentUser();
	if (!isInternalRole(user.role)) notFound();
	const existing = await listUploadTargets();
	return (
		<PageShell width="narrow">
			<PageHeader
				breadcrumbs={[{ href: "/projects", label: "Projects" }]}
				title="New project"
				description="Give the project a clear title and add its files. You can add more files at any time."
			/>
			<NewProjectForm existing={existing} />
		</PageShell>
	);
}
