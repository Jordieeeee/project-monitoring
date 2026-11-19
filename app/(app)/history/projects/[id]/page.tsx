import { notFound } from "next/navigation";
import { listHistoricalRecords } from "@/lib/server/history/queries";
import { LinkButton } from "@/components/link-button";
import { formatPeriod } from "@/lib/periods";
import { REPORT_STATUS_LABELS } from "@/lib/constants";
import { PageHeader, PageShell } from "../../../_components/page-shell";
export const metadata = { title: "Retained historical records" };
export default async function HistoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const data = await listHistoricalRecords(id, query.page);
  if (!data.project) notFound();
  return <PageShell><PageHeader title="Retained historical records" description={`${data.project.name} · original records preserved without an active reporting workflow`} breadcrumbs={[{ href: "/projects", label: "Projects" }, { href: `/projects/${id}`, label: data.project.name }, { href: `/projects/${id}?tab=activity`, label: "Activity" }]} />
    <div className="divide-y rounded-xl border bg-card">{data.records.map(record => <article key={record.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><p className="text-sm">{formatPeriod(record.period)} · revision {record.revisionNo} · {REPORT_STATUS_LABELS[record.status]} · {record.submittedBy.name}</p><LinkButton variant="outline" size="sm" href={`/history/reports/${record.id}`}>View retained record</LinkButton></article>)}{!data.count && <p className="p-5 text-sm text-muted-foreground">No historical records for this project.</p>}</div>
    <nav aria-label="Historical record pagination" className="flex flex-wrap items-center gap-3 text-sm"><span>{data.count} records · Page {data.page}</span>{data.page > 1 && <LinkButton variant="outline" href={`?page=${data.page-1}`}>Previous</LinkButton>}{data.page*30 < data.count && <LinkButton variant="outline" href={`?page=${data.page+1}`}>Next</LinkButton>}</nav>
  </PageShell>;
}
