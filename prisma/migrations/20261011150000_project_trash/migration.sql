-- Recoverable project deletion; all existing records, relationships and files remain.
ALTER TABLE "projects" ADD COLUMN "deletedAt" TIMESTAMP(3), ADD COLUMN "deletedById" TEXT;
ALTER TABLE "projects" ADD CONSTRAINT "projects_deletedById_fkey"
  FOREIGN KEY ("deletedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects" ADD CONSTRAINT "projects_deletion_metadata"
  CHECK (("deletedAt" IS NULL) = ("deletedById" IS NULL));
CREATE INDEX "projects_deletedAt_idx" ON "projects"("deletedAt");
