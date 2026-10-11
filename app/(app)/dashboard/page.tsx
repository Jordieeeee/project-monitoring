import Link from "next/link";
import { ArrowUpRight, FolderKanban, Files, Upload, Shapes } from "lucide-react";
import { getDocumentDashboard } from "@/lib/server/dashboard/queries";
import { fileTypeLabel } from "@/lib/documents";
import { formatDateTime } from "@/lib/periods";
import { AnchorButton, LinkButton } from "@/components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
export const metadata = { title: "Project and document overview" };
export default async function DashboardPage() {
  const data = await getDocumentDashboard();
  return <PageShell>
    <PageHeader title="Dashboard" description="Your district’s projects and document repository at a glance." actions={<LinkButton href="/documents?upload=1"><Upload className="size-4" aria-hidden="true" />Upload document</LinkButton>} />
    <div className="grid gap-4 sm:grid-cols-2">
      {[{ label: "Total Projects", count: data.totalProjects, href: "/projects", Icon: FolderKanban, detail: "Registered projects, including archives" }, { label: "Total Documents", count: data.totalDocuments, href: "/documents", Icon: Files, detail: "Stored documents · versions counted once" }].map(({ label, count, href, Icon, detail }) => <Link key={label} href={href} className="group rounded-xl border bg-card p-6 transition-colors hover:border-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <div className="flex items-center justify-between"><span className="flex items-center gap-3 font-medium"><span className="rounded-lg bg-secondary p-2.5 text-primary"><Icon className="size-5" aria-hidden="true" /></span>{label}</span><ArrowUpRight className="size-5 text-muted-foreground group-hover:text-primary" aria-hidden="true" /></div>
        <p className="num mt-5 text-4xl font-semibold tracking-tight">{count.toLocaleString("en-PH")}</p><p className="mt-2 text-xs text-muted-foreground">{detail}</p>
      </Link>)}
    </div>
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
      <section className="min-w-0 rounded-xl border bg-card" aria-labelledby="recent-uploads">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-5"><h2 id="recent-uploads" className="flex items-center gap-2 font-semibold"><Upload className="size-5 text-primary" aria-hidden="true" />Recent Uploads</h2><LinkButton variant="outline" size="sm" href="/documents">View All Documents</LinkButton></div>
        <div className="divide-y">{data.recent.map(version => <article key={version.id} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1"><Link href={`/documents/${version.documentId}`} className="break-words font-medium underline-offset-4 hover:underline">{version.title}</Link><p className="mt-1 text-sm text-muted-foreground"><Link className="hover:underline" href={`/projects/${version.projectId}?tab=documents`}>{version.projectName}</Link></p></div><span className="rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground">{fileTypeLabel(version.mimeType)}</span></div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><p className="text-xs leading-relaxed text-muted-foreground">{formatDateTime(version.uploadedAt)} · v{version.versionNo}<br />Uploaded by {version.uploadedByName}</p><div className="flex gap-2"><LinkButton size="sm" variant="outline" href={`/documents/${version.documentId}`}>View</LinkButton><AnchorButton size="sm" variant="outline" href={`/documents/${version.documentId}/versions/${version.id}?download=1`}>Download<span className="sr-only"> {version.title}, version {version.versionNo}</span></AnchorButton></div></div>
        </article>)}{!data.recent.length && <div className="p-8 text-center"><Files className="mx-auto mb-3 size-8 text-muted-foreground" aria-hidden="true" /><p className="font-medium">Your repository is ready</p><p className="mt-2 text-sm text-muted-foreground">Successful document uploads will appear here.</p><LinkButton className="mt-4" href="/documents?upload=1">Upload a document</LinkButton></div>}</div>
      </section>
      <section className="rounded-xl border bg-card p-5" aria-labelledby="file-type-summary"><h2 id="file-type-summary" className="flex items-center gap-2 font-semibold"><Shapes className="size-5 text-primary" aria-hidden="true" />Documents by File Type</h2><p className="mt-2 text-xs text-muted-foreground">Based on the validated format of each current document version.</p><div className="mt-5 space-y-4">{data.fileTypes.map(type => <Link key={type.key} href={`/documents?fileType=${type.key}`} className="block rounded-md p-1 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"><div className="flex items-center justify-between gap-3 text-sm"><span>{type.label}</span><span className="num font-semibold">{type.count.toLocaleString("en-PH")}</span></div><div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${data.totalDocuments ? type.count/data.totalDocuments*100 : 0}%` }} /></div></Link>)}</div>{!data.totalDocuments && <p className="mt-5 text-xs text-muted-foreground">No stored documents yet.</p>}</section>
    </div>
  </PageShell>;
}
