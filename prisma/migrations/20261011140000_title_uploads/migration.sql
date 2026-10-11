-- Existing values, IDs, categories and file references are preserved.
ALTER TABLE projects ALTER COLUMN location DROP NOT NULL,
  ALTER COLUMN budget DROP NOT NULL, ALTER COLUMN contractor DROP NOT NULL,
  ALTER COLUMN "startDate" DROP NOT NULL, ALTER COLUMN "targetCompletionDate" DROP NOT NULL;

-- Exact identity only: canonical Unicode, case and whitespace; never punctuation or fuzzy matching.
CREATE FUNCTION twd_project_title(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(normalize(btrim(regexp_replace(value, '[[:space:]]+', ' ', 'g')), NFC));
$$;
CREATE INDEX projects_normalized_title_idx ON projects (twd_project_title(name));
-- Preserve historical duplicates, but stop new duplicates from every write path.
CREATE FUNCTION twd_unique_project_title() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE title_key text := twd_project_title(NEW.name);
BEGIN
  IF TG_OP = 'UPDATE' AND title_key = twd_project_title(OLD.name) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('twd-project-title:' || title_key, 0));
  IF EXISTS (SELECT 1 FROM projects WHERE twd_project_title(name)=title_key AND id<>NEW.id) THEN
    RAISE EXCEPTION 'Project title already exists' USING ERRCODE='23505', CONSTRAINT='projects_normalized_title_guard';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER projects_title_guard BEFORE INSERT OR UPDATE OF name ON projects
FOR EACH ROW EXECUTE FUNCTION twd_unique_project_title();

ALTER TABLE documents ADD COLUMN "currentMimeType" text;
CREATE FUNCTION twd_document_current_mime() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT "mimeType" INTO NEW."currentMimeType" FROM document_versions
    WHERE "documentId"=NEW.id AND "versionNo"=NEW."currentVersionNo" AND state='READY';
  RETURN NEW;
END;
$$;
CREATE TRIGGER documents_current_mime BEFORE INSERT OR UPDATE OF "currentVersionNo", "currentMimeType" ON documents
FOR EACH ROW EXECUTE FUNCTION twd_document_current_mime();
CREATE FUNCTION twd_version_current_mime() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE documents SET "currentMimeType"=NULL WHERE id=NEW."documentId" AND "currentVersionNo"=NEW."versionNo";
  RETURN NEW;
END;
$$;
CREATE TRIGGER versions_current_mime AFTER INSERT OR UPDATE OF state ON document_versions
FOR EACH ROW EXECUTE FUNCTION twd_version_current_mime();
UPDATE documents SET "currentMimeType"=NULL;
CREATE INDEX documents_deleted_mime_idx ON documents ("deletedAt", "currentMimeType");
