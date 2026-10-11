import { notFound, redirect } from "next/navigation";
import { getProject } from "@/lib/server/projects/queries";
import { projectHref } from "@/lib/workspace";
export default async function ProjectMonitoringPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await getProject(projectId);
  if (!project) notFound();
  redirect(projectHref(project.id));
}
