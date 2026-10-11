import Link from "next/link";
import { PageHeader } from "../../_components/page-shell";
import { AnchorButton, LinkButton } from "@/components/link-button";
import { DOCUMENT_STATE_LABELS, fileTypeLabel, canUploadDocuments } from "@/lib/documents";
import { formatFileSize } from "@/lib/attachments";
import { formatDateTime } from "@/lib/periods";
import { listDocuments, getHistoricalProjectFiles } from "@/lib/server/documents/queries";
import { DocumentFilters } from "./document-filters";
import { UploadForm } from "./upload-form";
export type DocumentQuery = { q?: string; fileType?: string; trash?: string; page?: string; upload?: string; historyPage?: string; };
export async function DocumentRepository({ projectId, projectStatus, query }: { projectId?: string; projectStatus?: string; query: DocumentQuery; }) {
  const data = await listDocuments({ projectId, q: query.q, fileType: query.fileType, trash: query.trash === "1", page: Number(query.page) });
  const selected = data.projects.find(p => p.id === projectId);
  const inProject = !!projectId && !!projectStatus;
  const url = (changes: Record<string, string>) => {
    const params = new URLSearchParams();
    if(inProject) params.set("tab", "documents");
    for(const key of ["q", "fileType", "trash", "page", "historyPage"] as const) if(query[key]) params.set(key, query[key]!);
    for(const [key, value] of Object.entries(changes)) { if(value) params.set(key, value); else params.delete(key); }
    return `${inProject ? `/projects/${encodeURIComponent(projectId!)}` : "/documents"}?${params}`;
  };
  const historical = selected && query.trash !== "1" ? await getHistoricalProjectFiles(selected.id, query.historyPage, query.q) : null;
  const canUpload = canUploadDocuments(data.user.role, selected?.status);
  return <section className="space-y-5" aria-label="Document repository">
    {inProject ? <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Project Documents</h2>
        <p className="mt-1 text-sm text-muted-foreground">Organized files and retained versions for this project.</p>
      </div>
      {canUpload && query.upload !== "1" && <LinkButton href={url({ upload: "1" })} scroll={false}>Upload document</LinkButton>}</div>
      : <PageHeader title="Documents" description="Find project files, preview supported formats, and explore version history."
        actions={canUpload && query.upload !== "1" && <LinkButton href={url({ upload: "1" })}>Upload document</LinkButton>} />}
    {query.upload === "1" && canUpload && <section className="rounded-xl border bg-card p-5" id="upload-document">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Upload Document</h2>
        <LinkButton variant="outline" size="sm" href={url({ upload: "" })} scroll={false}>Close upload</LinkButton>
      </div>
      <div className="mx-auto max-w-2xl"><UploadForm projectId={projectId} projectTitle={selected?.name} /></div>
    </section>}
    <DocumentFilters key={JSON.stringify([projectId, query.q, query.fileType, query.trash])} projectId={projectId} q={query.q} fileType={query.fileType} trash={query.trash} canTrash={data.user.role === "ADMIN"} />
    <div className="divide-y rounded-xl border bg-card">
      {data.documents.map(doc => {
        const version = doc.currentVersion ?? doc.versions[0];
        const latest = doc.versions[0];
        return <article key={doc.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
          <div className="min-w-0 flex-1">
            <Link className="break-words font-medium underline-offset-4 hover:underline" href={`/documents/${doc.id}`}>{doc.title}</Link>
            <p className="mt-1 text-xs text-muted-foreground">{!inProject && `${doc.project.name} · `}{doc.deletedAt ? "In trash" : version ? DOCUMENT_STATE_LABELS[version.state] : "No available version"}</p>
            {version && <p className="mt-2 break-words text-sm">{version.filename} <span className="text-muted-foreground">· {fileTypeLabel(version.mimeType)} · {formatFileSize(version.fileSize)} · v{version.versionNo}</span>
            </p>}
            {version?.description && <p className="mt-3 max-w-prose break-words text-sm leading-relaxed">{version.description}</p>}
            {version && !version.description && <p className="mt-2 text-xs text-muted-foreground">{["PENDING", "PROCESSING"].includes(version.descriptionState) ? "Preparing description…" : "No description yet. Open details to add one."}</p>}
            {version && <p className="mt-1 text-xs text-muted-foreground">{version.uploadedBy.name} · {formatDateTime(version.uploadedAt)}</p>}
            {latest && version && latest.id !== version.id && <p className="mt-1 text-xs text-muted-foreground">Latest attempt v{latest.versionNo}: {DOCUMENT_STATE_LABELS[latest.state]}. The previous available version is retained.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <LinkButton href={`/documents/${doc.id}`} variant="outline" size="sm">Details & versions</LinkButton>
            {!doc.deletedAt && version?.state === "READY" && <>
              {(version.mimeType === "application/pdf" || version.mimeType.startsWith("image/")) && <AnchorButton variant="outline" size="sm" href={`/documents/${doc.id}/versions/${version.id}`} target="_blank" rel="noopener noreferrer">Preview<span className="sr-only"> (opens a new tab)</span>
              </AnchorButton>}
              <AnchorButton variant="outline" size="sm" href={`/documents/${doc.id}/versions/${version.id}?download=1`}>Download</AnchorButton>
            </>}
          </div>
        </article>;
      })}
      {!data.documents.length && <p className="p-6 text-sm text-muted-foreground">{query.trash === "1" ? "No documents in trash match your filters." : "No matching repository documents. Try another search or review the project’s historical attachments."}</p>}
    </div>
    <nav aria-label="Document pagination" className="flex flex-wrap gap-4 text-sm">
      <span className="text-muted-foreground">{data.count} documents · Page {data.page}</span>{data.page > 1 && <LinkButton variant="outline" size="sm" href={url({ page: String(data.page - 1) })}>Previous</LinkButton>}{data.page * 40 < data.count && <LinkButton variant="outline" size="sm" href={url({ page: String(data.page + 1) })}>Next</LinkButton>}</nav>
    {historical && historical.count > 0 && <details className="rounded-xl border bg-card p-5" open>
      <summary className="cursor-pointer font-semibold">Historical report attachments ({historical.count})</summary>
      <p className="mt-3 text-sm text-muted-foreground">Original evidence remains on its historical record. The file-type filter applies to repository documents; historical originals remain available below.</p>
      <div className="mt-4 divide-y">{historical.files.map(file => <article key={file.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium">{file.filename}</p>
          <p className="mt-1 text-xs text-muted-foreground">{fileTypeLabel(file.mimeType)} · {formatFileSize(file.fileSize)} · {file.uploadedBy.name} · {formatDateTime(file.uploadedAt)}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <LinkButton variant="outline" size="sm" href={`/history/reports/${file.reportId}`}>Original record</LinkButton>
          <AnchorButton variant="outline" size="sm" href={`/attachments/${file.id}?download=1`}>Download</AnchorButton>
        </div>
      </article>)}</div>
      <nav aria-label="Historical attachment pagination" className="mt-4 flex flex-wrap items-center gap-2 text-sm">{historical.page > 1 && <LinkButton variant="outline" size="sm" href={url({ historyPage: String(historical.page - 1) })}>Previous</LinkButton>}{historical.page * 30 < historical.count && <LinkButton variant="outline" size="sm" href={url({ historyPage: String(historical.page + 1) })}>Next</LinkButton>}</nav>
    </details>}
    {!inProject && !selected && <p className="text-xs text-muted-foreground">Open a project’s Documents section to browse historical report attachments alongside repository documents.</p>}
  </section>;
}
