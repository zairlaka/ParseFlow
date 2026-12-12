-- AlterTable
ALTER TABLE "AiProcessingLog" ADD COLUMN     "acceptedCount" INTEGER,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "rejectedCount" INTEGER,
ADD COLUMN     "rejectionReasons" JSONB,
ADD COLUMN     "requestedCount" INTEGER;

-- CreateIndex
CREATE INDEX "AiProcessingLog_documentId_createdAt_idx" ON "AiProcessingLog"("documentId", "createdAt");
