import { AnchorButton, LinkButton } from "@/components/link-button";
import { notFound } from "next/navigation";
import { PageHeader, PageShell } from "../../_components/page-shell";
import { getDocument } from "@/lib/server/documents/queries";
import { fileTypeLabel, DOCUMENT_STATE_LABELS, canUploadDocuments } from "@/lib/documents";
import { Textarea } from "@/components/ui/textarea";
import { DescriptionStatus } from "../_components/description-status";
import { manageDocument, editDocumentDescription } from "@/lib/server/documents/actions";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { formatFileSize } from "@/lib/attachments";
import { UploadForm } from "../_components/upload-form";
export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doc = await getDocument(id);
  if (!doc) notFound();
  const manage = doc.user.role === "ADMIN" && doc.project.status !== "ARCHIVED";
  return (
    <PageShell>
      <PageHeader
        title={doc.title}
        description={`${doc.project.name} · ${fileTypeLabel(doc.versions.find(v => v.versionNo === doc.currentVersionNo)?.mimeType ?? "")}${doc.deletedAt ? " · In trash" : ""}`}
      />
      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        <LinkButton variant="outline"
          href={`/projects/${doc.project.id}?tab=documents`}

        >
          Project documents
        </LinkButton>
        <LinkButton variant="outline" href={`/projects/${doc.project.id}`} >
          Project details
        </LinkButton>
      </div>
      <h2 className="mb-3 font-semibold">Version history</h2>
      <div className="space-y-3">
        {doc.versions.map((version) => (
          <section key={version.id} className="rounded-lg border bg-card p-4">
            <div className="flex flex-wrap justify-between gap-3">
              <p className="font-medium">
                v{version.versionNo} · {version.filename}
                {version.versionNo === doc.currentVersionNo ? " · Current" : ""}
              </p>
              <span className="text-sm">{DOCUMENT_STATE_LABELS[version.state]}</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatFileSize(version.fileSize)} · {version.uploadedBy.name} ·{" "}
              {version.uploadedAt.toLocaleString("en-PH", {
                timeZone: "Asia/Manila",
              })}
            </p>
            <div className="mt-4 space-y-2 border-t pt-4">
              <h3 className="text-sm font-medium">Description</h3>
              {version.description && <p className="max-w-prose whitespace-pre-wrap break-words text-sm leading-relaxed">{version.description}</p>}
              <DescriptionStatus state={version.descriptionState} />
              {version.descriptionSource && <p className="text-xs text-muted-foreground">{version.descriptionSource}{version.descriptionUpdatedAt ? ` · ${version.descriptionUpdatedAt.toLocaleString("en-PH", { timeZone: "Asia/Manila" })}` : ""}</p>}
              {version.descriptionError && <p className="text-xs text-muted-foreground">{version.descriptionError}</p>}
              {version.state === "READY" && !doc.deletedAt && canUploadDocuments(doc.user.role, doc.project.status) && <details><summary className="cursor-pointer rounded-md text-sm text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">Edit description</summary><div className="mt-3">
                <ActionForm action={editDocumentDescription.bind(null, id, version.id)} label="Save description">
                  <input type="hidden" name="descriptionRevision" value={version.descriptionRevision} />
                  <label className="block text-sm">Description for version {version.versionNo}<Textarea name="description" defaultValue={version.description ?? ""} required maxLength={2000} className="mt-2" /></label>
                  <p className="text-xs text-muted-foreground">Your edit is preserved and recorded in the project history.</p>
                </ActionForm>
              </div></details>}
              {version.state === "READY" && version.backend === "LOCAL" && version.descriptionState === "UNAVAILABLE" && !doc.deletedAt && canUploadDocuments(doc.user.role, doc.project.status) && <ActionForm action={editDocumentDescription.bind(null, id, version.id)} label="Retry automatic description" variant="outline"><input type="hidden" name="intent" value="retry" /><input type="hidden" name="descriptionRevision" value={version.descriptionRevision} /></ActionForm>}
            </div>
            {version.replacementNote && (
              <p className="mt-2 text-sm">{version.replacementNote}</p>
            )}
            {version.failureReason && (
              <p role="status" className="mt-2 text-sm">
                {version.failureReason}
              </p>
            )}
            {version.state === "READY" && !doc.deletedAt && (
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                {(version.mimeType === "application/pdf" ||
                  version.mimeType.startsWith("image/")) && (
                  <AnchorButton variant="outline" size="sm"

                    href={`/documents/${id}/versions/${version.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Preview<span className="sr-only"> (opens in a new tab)</span>
                  </AnchorButton>
                )}
                <AnchorButton variant="outline" size="sm"

                  href={`/documents/${id}/versions/${version.id}?download=1`}
                >
                  Download
                </AnchorButton>
              </div>
            )}
          </section>
        ))}
      </div>
      {canUploadDocuments(doc.user.role, doc.project.status) && (
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {!doc.deletedAt && (
            <section className="rounded-lg border bg-card p-5">
              <h2 className="mb-4 font-semibold">Replace document</h2>
              <UploadForm
                projectId={doc.project.id}
                documentId={id}
                projectTitle={doc.project.name}
                currentVersion={doc.currentVersionNo}
              />
            </section>
          )}
          {manage && <section className="space-y-5 rounded-lg border bg-card p-5">
            <h2 className="font-semibold">Document management</h2>
            {!doc.deletedAt && (
              <ActionForm
                action={manageDocument.bind(null, id)}
                label="Save title"
              >
                <input type="hidden" name="intent" value="edit" />
                <label className="block text-sm">
                  Title
                  <Input
                    name="title"
                    defaultValue={doc.title}
                    required
                    maxLength={180}
                  />
                </label>
              </ActionForm>
            )}
            <ActionForm
              variant={doc.deletedAt ? "outline" : "destructive"}
              pendingLabel={doc.deletedAt ? "Restoring document…" : "Moving document to trash…"}
              confirmMessage={doc.deletedAt ? undefined : "Move this document to trash? Versions and official evidence will be retained."}
              action={manageDocument.bind(null, id)}
              label={doc.deletedAt ? "Restore document" : "Move to trash"}
            >
              <input
                type="hidden"
                name="intent"
                value={doc.deletedAt ? "restore" : "delete"}
              />
              <p className="text-xs text-muted-foreground">
                Versions and official evidence are retained. Archived projects
                are read-only.
              </p>
            </ActionForm>
          </section>}
        </div>
      )}
    </PageShell>
  );
}
