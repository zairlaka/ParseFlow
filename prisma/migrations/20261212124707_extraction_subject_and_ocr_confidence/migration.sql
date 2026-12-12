-- AlterTable
ALTER TABLE "ExtractedField" ADD COLUMN     "ocrConfidence" DOUBLE PRECISION,
ADD COLUMN     "subject" TEXT;

-- CreateIndex
CREATE INDEX "ExtractedField_documentId_fieldKey_idx" ON "ExtractedField"("documentId", "fieldKey");
