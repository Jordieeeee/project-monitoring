-- AlterTable
ALTER TABLE "activity_logs" ADD COLUMN     "details" JSONB;

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "originalStartDate" TIMESTAMP(3),
ADD COLUMN     "originalTargetCompletionDate" TIMESTAMP(3);
