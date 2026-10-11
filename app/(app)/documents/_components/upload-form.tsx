import { randomUUID } from "node:crypto";
import { uploadReadiness } from "@/lib/server/documents/storage";
import { UploadFields } from "./upload-fields";

export async function UploadForm({ projectId, projectTitle, documentId, currentVersion = 0 }: {
  projectId?: string; projectTitle?: string; documentId?: string; currentVersion?: number;
}) {
  const readiness = await uploadReadiness();
  return <UploadFields projectId={projectId} projectTitle={projectTitle} documentId={documentId} currentVersion={currentVersion} operationId={randomUUID()} setupMessage={readiness.ready ? undefined : readiness.message} />;
}
