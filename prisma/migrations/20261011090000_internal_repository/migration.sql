-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('CONTRACTS', 'PLANS', 'REPORTS', 'PHOTOS', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentState" AS ENUM ('PENDING', 'READY', 'QUARANTINED', 'MISSING', 'FAILED');

-- CreateEnum
CREATE TYPE "StorageBackend" AS ENUM ('LOCAL', 'SUPABASE');

-- AlterEnum
ALTER TYPE "ReportStatus" ADD VALUE 'PUBLISHED';

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "responsibleId" TEXT;

-- AlterTable
ALTER TABLE "progress_reports" ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'LEGACY_SLW',
ADD COLUMN     "publishedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL DEFAULT 'OTHER',
    "currentVersionNo" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "filename" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "backend" "StorageBackend" NOT NULL DEFAULT 'LOCAL',
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "sha256" TEXT,
    "state" "DocumentState" NOT NULL DEFAULT 'PENDING',
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacementNote" TEXT,
    "sourceAttachmentId" TEXT,
    "operationId" TEXT NOT NULL,
    "failureReason" TEXT,

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_documents" (
    "reportId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,

    CONSTRAINT "report_documents_pkey" PRIMARY KEY ("reportId","versionId")
);

-- CreateTable
CREATE TABLE "project_milestones" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "responsibleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documents_projectId_deletedAt_category_idx" ON "documents"("projectId", "deletedAt", "category");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_storageKey_key" ON "document_versions"("storageKey");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_sourceAttachmentId_key" ON "document_versions"("sourceAttachmentId");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_operationId_key" ON "document_versions"("operationId");

-- CreateIndex
CREATE INDEX "document_versions_state_uploadedAt_idx" ON "document_versions"("state", "uploadedAt");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_documentId_versionNo_key" ON "document_versions"("documentId", "versionNo");

-- CreateIndex
CREATE INDEX "project_milestones_projectId_dueDate_idx" ON "project_milestones"("projectId", "dueDate");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_documents" ADD CONSTRAINT "report_documents_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "progress_reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_documents" ADD CONSTRAINT "report_documents_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "document_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- New business tables follow existing deny-all browser data-API policy.
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions ADD CONSTRAINT document_version_positive CHECK ("versionNo" > 0 AND "fileSize" > 0 AND "fileSize" <= 20971520);
ALTER TABLE document_versions ADD CONSTRAINT local_ready_checksum CHECK (NOT (backend = 'LOCAL' AND state = 'READY') OR (sha256 IS NOT NULL AND sha256 ~ '^[0-9a-f]{64}$'));
ALTER TABLE documents ADD CONSTRAINT document_current_nonnegative CHECK ("currentVersionNo" >= 0);
ALTER TABLE documents ADD CONSTRAINT "documents_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE document_versions ADD CONSTRAINT "document_versions_sourceAttachmentId_fkey" FOREIGN KEY ("sourceAttachmentId") REFERENCES attachments(id) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve official updates and historical submissions even through future code paths.
CREATE FUNCTION protect_progress_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status::text = 'PUBLISHED' OR OLD.origin = 'LEGACY_SLW' THEN
    RAISE EXCEPTION 'Official and historical reports are immutable; create a revision';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER progress_record_immutable BEFORE UPDATE OR DELETE ON progress_reports FOR EACH ROW EXECUTE FUNCTION protect_progress_record();

CREATE FUNCTION protect_document_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Document versions must be retained'; END IF;
  IF (NEW."documentId", NEW."versionNo", NEW.filename, NEW."mimeType", NEW."fileSize", NEW."uploadedById", NEW."uploadedAt", NEW."sourceAttachmentId", NEW."operationId", NEW."replacementNote")
     IS DISTINCT FROM
     (OLD."documentId", OLD."versionNo", OLD.filename, OLD."mimeType", OLD."fileSize", OLD."uploadedById", OLD."uploadedAt", OLD."sourceAttachmentId", OLD."operationId", OLD."replacementNote") THEN
    RAISE EXCEPTION 'Document version identity and content metadata are immutable';
  END IF;
  IF OLD.backend::text = 'LOCAL' AND (NEW."storageKey", NEW.backend, NEW.sha256) IS DISTINCT FROM (OLD."storageKey", OLD.backend, OLD.sha256) THEN
    RAISE EXCEPTION 'Local content identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER document_version_immutable BEFORE UPDATE OR DELETE ON document_versions FOR EACH ROW EXECUTE FUNCTION protect_document_version();

CREATE FUNCTION protect_report_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE report_project text; document_project text; report_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT status::text INTO report_status FROM progress_reports WHERE id = OLD."reportId";
    IF report_status IN ('PUBLISHED', 'APPROVED') THEN RAISE EXCEPTION 'Official evidence must be retained'; END IF;
    RETURN OLD;
  END IF;
  SELECT "projectId", status::text INTO report_project, report_status FROM progress_reports WHERE id = NEW."reportId";
  SELECT d."projectId" INTO document_project FROM document_versions v JOIN documents d ON d.id = v."documentId" WHERE v.id = NEW."versionId";
  IF report_project IS DISTINCT FROM document_project THEN RAISE EXCEPTION 'Evidence must belong to the report project'; END IF;
  IF report_status = 'PUBLISHED' THEN RAISE EXCEPTION 'Published evidence is immutable'; END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT status::text INTO report_status FROM progress_reports WHERE id = OLD."reportId";
    IF report_status IN ('PUBLISHED', 'APPROVED') THEN RAISE EXCEPTION 'Official evidence must be retained'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER report_document_project_guard BEFORE INSERT OR UPDATE OR DELETE ON report_documents FOR EACH ROW EXECUTE FUNCTION protect_report_document();

-- Moving a logical document to another project would silently change pinned evidence.
CREATE FUNCTION protect_document_project() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."projectId" IS DISTINCT FROM OLD."projectId" OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Document project identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER document_project_immutable BEFORE UPDATE ON documents FOR EACH ROW EXECUTE FUNCTION protect_document_project();
