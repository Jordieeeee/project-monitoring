import { notFound } from "next/navigation";
import { getHistoricalRecord } from "@/lib/server/history/queries";
import { getReportAttachments } from "@/lib/server/attachments/queries";
import { AttachmentList } from "@/components/attachment-list";
import { AnchorButton } from "@/components/link-button";
import { formatPeriod, formatDateTime } from "@/lib/periods";
import { REPORT_STATUS_LABELS, REVIEW_ACTION_LABELS } from "@/lib/constants";
import { PageHeader, PageShell } from "../../../_components/page-shell";
export const metadata = { title: "Retained historical record" };
export default async function HistoricalRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await getHistoricalRecord(id);
  if (!record) notFound();
  const evidence = await getReportAttachments(id);
  return <PageShell width="narrow">
    <PageHeader title={`${record.project.name} · ${formatPeriod(record.period)}`} description="Retained historical record · read-only"
      breadcrumbs={[{ href: "/projects", label: "Projects" }, { href: `/projects?project=${encodeURIComponent(record.projectId)}`, label: record.project.name }, { href: `/history/projects/${record.projectId}`, label: "Historical records" }]} />
    <section className="space-y-5 rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">This record predates retirement of Progress Updates. Its original values, files and attribution are preserved.</p>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div><dt className="eyebrow">Original status</dt><dd className="mt-1">{REPORT_STATUS_LABELS[record.status]} · revision {record.revisionNo}</dd></div>
        <div><dt className="eyebrow">Recorded by</dt><dd className="mt-1">{record.submittedBy.name} · {formatDateTime(record.createdAt)}</dd></div>
        <div><dt className="eyebrow">Original percentage</dt><dd className="mt-1">{record.actualPercentage.toString()}%</dd></div>
        {[ ["Work accomplished",record.workAccomplished], ["Issues",record.issues], ["Remarks",record.remarks], ["Correction reason",record.correctionReason] ].map(([label, value]) => value && <div key={label} className="sm:col-span-2"><dt className="eyebrow">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value}</dd></div>)}
      </dl>
      <h2 className="font-semibold">Retained attachments</h2><AttachmentList attachments={evidence.attachments} emptyMessage="No original attachments." />
      {record.documents.map(({ version }) => <div key={version.id} className="flex flex-wrap items-center justify-between gap-3 text-sm"><p className="break-words">{version.filename} · v{version.versionNo} · {version.state}</p>{version.state === "READY" && <AnchorButton variant="outline" href={`/documents/${version.documentId}/versions/${version.id}?download=1`}>Download retained version</AnchorButton>}</div>)}
      {record.reviewActions.length > 0 && <details><summary className="cursor-pointer font-medium">Original review decisions</summary><ul className="mt-3 space-y-3 text-sm">{record.reviewActions.map(entry => <li key={entry.id}><p>{REVIEW_ACTION_LABELS[entry.action]} · {entry.actedBy.name} · {formatDateTime(entry.actedAt)}</p><p className="whitespace-pre-wrap">{entry.comments}</p></li>)}</ul></details>}
    </section>
  </PageShell>;
}
