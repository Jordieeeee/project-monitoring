-- Permanent deletion of an ARCHIVED project, with everything it holds
-- (the user's call, 2026-11-22: "Delete" on the Archived view).
--
-- The immutability guards from 20261011090000_internal_repository stay in
-- force for every other DELETE. The one exception is the purge transaction of
-- deleteArchivedProject (lib/server/projects/actions.ts): it sets the
-- transaction-local setting twd.purge_project to that project's id, and only
-- rows belonging to THAT project, while it is still ARCHIVED, may then be
-- deleted. The setting ends with the transaction (set_config(..., true)), so it
-- cannot leak into a later request on the same pooled connection. UPDATE rules
-- are unchanged.

CREATE FUNCTION twd_purge_allows(project_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT project_id IS NOT NULL
     AND current_setting('twd.purge_project', true) = project_id
     AND EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.status = 'ARCHIVED');
$$;

CREATE OR REPLACE FUNCTION protect_progress_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND twd_purge_allows(OLD."projectId") THEN RETURN OLD; END IF;
  IF OLD.status::text = 'PUBLISHED' OR OLD.origin = 'LEGACY_SLW' THEN
    RAISE EXCEPTION 'Official and historical reports are immutable; create a revision';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION protect_document_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF twd_purge_allows((SELECT d."projectId" FROM documents d WHERE d.id = OLD."documentId")) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Document versions must be retained';
  END IF;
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

CREATE OR REPLACE FUNCTION protect_report_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE report_project text; document_project text; report_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT "projectId", status::text INTO report_project, report_status FROM progress_reports WHERE id = OLD."reportId";
    IF twd_purge_allows(report_project) THEN RETURN OLD; END IF;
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
