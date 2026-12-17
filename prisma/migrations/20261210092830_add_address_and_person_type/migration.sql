-- AlterTable
ALTER TABLE "MR" ADD COLUMN "companyAddress" TEXT;

-- AlterTable
ALTER TABLE "VisitRequest" ADD COLUMN "requestedPersonType" TEXT;

-- AlterTable
ALTER TABLE "VisitingCard" ADD COLUMN "extractedAddress" TEXT;
