-- AlterTable
ALTER TABLE "progress_reports" ADD COLUMN     "correctionReason" TEXT,
ADD COLUMN     "isCorrection" BOOLEAN NOT NULL DEFAULT false;

-- A declared correction must carry a reason. Application validation is the
-- user-facing check; this is the backstop, like the percentage range checks.
ALTER TABLE "progress_reports"
  ADD CONSTRAINT correction_reason_required
  CHECK ("isCorrection" = false OR ("correctionReason" IS NOT NULL AND length(btrim("correctionReason")) > 0));
