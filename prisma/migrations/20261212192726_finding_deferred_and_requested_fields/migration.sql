-- AlterEnum
ALTER TYPE "FlagStatus" ADD VALUE 'deferred';

-- AlterTable
ALTER TABLE "AiProcessingLog" ADD COLUMN     "requestedFields" JSONB;
