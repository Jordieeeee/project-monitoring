-- Additive metadata only. Historical reports, attachments, baselines and versions are untouched.
ALTER TABLE document_versions
 ADD COLUMN description TEXT,
 ADD COLUMN "descriptionState" TEXT NOT NULL DEFAULT 'UNAVAILABLE',
 ADD COLUMN "descriptionSource" TEXT,
 ADD COLUMN "descriptionUpdatedAt" TIMESTAMP(3),
 ADD COLUMN "descriptionJobToken" TEXT,
 ADD COLUMN "descriptionStartedAt" TIMESTAMP(3),
 ADD COLUMN "descriptionRevision" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "descriptionError" TEXT;
ALTER TABLE document_versions ADD CONSTRAINT description_state_check CHECK ("descriptionState" IN ('PENDING','PROCESSING','GENERATED','MANUAL','UNAVAILABLE'));
ALTER TABLE document_versions ADD CONSTRAINT description_length_check CHECK (description IS NULL OR length(description) <= 2000);
CREATE INDEX document_description_queue_idx ON document_versions ("descriptionState", "uploadedAt") WHERE state = 'READY' AND backend = 'LOCAL';
CREATE INDEX document_recent_upload_idx ON document_versions ("uploadedAt" DESC, id DESC) WHERE state = 'READY';
