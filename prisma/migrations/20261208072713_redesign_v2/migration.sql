/*
  Warnings:

  - You are about to drop the column `checkedInAt` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `checkedInBy` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `code` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `codeStatus` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `decidedAt` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `decidedBy` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `doctorId` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `outcome` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `outcomeAskedAt` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `outcomeReminderAt` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `preferredDate` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `rescheduleCount` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `slotId` on the `VisitRequest` table. All the data in the column will be lost.
  - You are about to drop the column `status` on the `VisitRequest` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "MR" ADD COLUMN "altContactEmail" TEXT;
ALTER TABLE "MR" ADD COLUMN "altContactPhone" TEXT;
ALTER TABLE "MR" ADD COLUMN "division" TEXT;

-- CreateTable
CREATE TABLE "VisitingCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "mrId" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "rawText" TEXT,
    "extractedCompany" TEXT,
    "extractedDivision" TEXT,
    "extractedAltPhone" TEXT,
    "extractedAltEmail" TEXT,
    "extractedOther" TEXT,
    "extractionStatus" TEXT NOT NULL DEFAULT 'NEEDS_REVIEW',
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VisitingCard_mrId_fkey" FOREIGN KEY ("mrId") REFERENCES "MR" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AppointmentOption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "visitRequestId" TEXT NOT NULL,
    "rescheduleRequestId" TEXT,
    "doctorName" TEXT NOT NULL,
    "location" TEXT,
    "instructions" TEXT,
    "scheduledAt" DATETIME NOT NULL,
    "offeredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offeredBy" TEXT,
    CONSTRAINT "AppointmentOption_visitRequestId_fkey" FOREIGN KEY ("visitRequestId") REFERENCES "VisitRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AppointmentOption_rescheduleRequestId_fkey" FOREIGN KEY ("rescheduleRequestId") REFERENCES "RescheduleRequest" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "visitRequestId" TEXT NOT NULL,
    "selectedOptionId" TEXT,
    "appointmentStatus" TEXT NOT NULL DEFAULT 'SELECTED_PENDING_APPROVAL',
    "mrSelectedAt" DATETIME,
    "pcApprovedAt" DATETIME,
    "pcApprovedBy" TEXT,
    "code" TEXT,
    "codeStatus" TEXT,
    "checkedInAt" DATETIME,
    "checkedInBy" TEXT,
    "cancelReason" TEXT,
    "cancelledBy" TEXT,
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Appointment_visitRequestId_fkey" FOREIGN KEY ("visitRequestId") REFERENCES "VisitRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Appointment_selectedOptionId_fkey" FOREIGN KEY ("selectedOptionId") REFERENCES "AppointmentOption" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RescheduleRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "appointmentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "requestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME,
    "resolvedBy" TEXT,
    CONSTRAINT "RescheduleRequest_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "appointmentId" TEXT NOT NULL,
    "followUpStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "questionSentAt" DATETIME,
    "answeredAt" DATETIME,
    "notCompletedReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FollowUp_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Feedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "appointmentId" TEXT NOT NULL,
    "submittedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "text" TEXT NOT NULL,
    CONSTRAINT "Feedback_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_VisitRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ref" TEXT NOT NULL,
    "mrId" TEXT NOT NULL,
    "conversationId" TEXT,
    "purpose" TEXT,
    "doctorPreferenceMode" TEXT,
    "doctorPreferenceName" TEXT,
    "requestStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "submittedAt" DATETIME,
    "pcNotifiedAt" DATETIME,
    "reminderSentAt" DATETIME,
    "escalatedAt" DATETIME,
    "closeReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VisitRequest_mrId_fkey" FOREIGN KEY ("mrId") REFERENCES "MR" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VisitRequest" ("closeReason", "conversationId", "createdAt", "escalatedAt", "id", "mrId", "purpose", "ref", "reminderSentAt", "submittedAt", "updatedAt") SELECT "closeReason", "conversationId", "createdAt", "escalatedAt", "id", "mrId", "purpose", "ref", "reminderSentAt", "submittedAt", "updatedAt" FROM "VisitRequest";
DROP TABLE "VisitRequest";
ALTER TABLE "new_VisitRequest" RENAME TO "VisitRequest";
CREATE UNIQUE INDEX "VisitRequest_ref_key" ON "VisitRequest"("ref");
CREATE INDEX "VisitRequest_requestStatus_idx" ON "VisitRequest"("requestStatus");
CREATE INDEX "VisitRequest_mrId_requestStatus_idx" ON "VisitRequest"("mrId", "requestStatus");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "VisitingCard_mrId_idx" ON "VisitingCard"("mrId");

-- CreateIndex
CREATE INDEX "AppointmentOption_visitRequestId_idx" ON "AppointmentOption"("visitRequestId");

-- CreateIndex
CREATE INDEX "AppointmentOption_rescheduleRequestId_idx" ON "AppointmentOption"("rescheduleRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_visitRequestId_key" ON "Appointment"("visitRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_code_key" ON "Appointment"("code");

-- CreateIndex
CREATE INDEX "Appointment_appointmentStatus_idx" ON "Appointment"("appointmentStatus");

-- CreateIndex
CREATE INDEX "RescheduleRequest_appointmentId_idx" ON "RescheduleRequest"("appointmentId");

-- CreateIndex
CREATE INDEX "RescheduleRequest_status_idx" ON "RescheduleRequest"("status");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUp_appointmentId_key" ON "FollowUp"("appointmentId");

-- CreateIndex
CREATE INDEX "FollowUp_followUpStatus_idx" ON "FollowUp"("followUpStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Feedback_appointmentId_key" ON "Feedback"("appointmentId");
