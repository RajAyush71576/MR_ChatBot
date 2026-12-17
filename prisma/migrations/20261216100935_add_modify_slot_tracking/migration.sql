-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AppointmentOption" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "visitRequestId" TEXT NOT NULL,
    "rescheduleRequestId" TEXT,
    "doctorName" TEXT NOT NULL,
    "location" TEXT,
    "instructions" TEXT,
    "scheduledAt" DATETIME NOT NULL,
    "offeredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offeredBy" TEXT,
    "preApproved" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "AppointmentOption_visitRequestId_fkey" FOREIGN KEY ("visitRequestId") REFERENCES "VisitRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AppointmentOption_rescheduleRequestId_fkey" FOREIGN KEY ("rescheduleRequestId") REFERENCES "RescheduleRequest" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_AppointmentOption" ("doctorName", "id", "instructions", "location", "offeredAt", "offeredBy", "rescheduleRequestId", "scheduledAt", "visitRequestId") SELECT "doctorName", "id", "instructions", "location", "offeredAt", "offeredBy", "rescheduleRequestId", "scheduledAt", "visitRequestId" FROM "AppointmentOption";
DROP TABLE "AppointmentOption";
ALTER TABLE "new_AppointmentOption" RENAME TO "AppointmentOption";
CREATE INDEX "AppointmentOption_visitRequestId_idx" ON "AppointmentOption"("visitRequestId");
CREATE INDEX "AppointmentOption_rescheduleRequestId_idx" ON "AppointmentOption"("rescheduleRequestId");
CREATE TABLE "new_VisitRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ref" TEXT NOT NULL,
    "mrId" TEXT NOT NULL,
    "conversationId" TEXT,
    "purpose" TEXT,
    "requestedPersonType" TEXT,
    "doctorPreferenceMode" TEXT,
    "doctorPreferenceName" TEXT,
    "requestStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "submittedAt" DATETIME,
    "pcNotifiedAt" DATETIME,
    "reminderSentAt" DATETIME,
    "escalatedAt" DATETIME,
    "closeReason" TEXT,
    "modifyUsed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VisitRequest_mrId_fkey" FOREIGN KEY ("mrId") REFERENCES "MR" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VisitRequest" ("closeReason", "conversationId", "createdAt", "doctorPreferenceMode", "doctorPreferenceName", "escalatedAt", "id", "mrId", "pcNotifiedAt", "purpose", "ref", "reminderSentAt", "requestStatus", "requestedPersonType", "submittedAt", "updatedAt") SELECT "closeReason", "conversationId", "createdAt", "doctorPreferenceMode", "doctorPreferenceName", "escalatedAt", "id", "mrId", "pcNotifiedAt", "purpose", "ref", "reminderSentAt", "requestStatus", "requestedPersonType", "submittedAt", "updatedAt" FROM "VisitRequest";
DROP TABLE "VisitRequest";
ALTER TABLE "new_VisitRequest" RENAME TO "VisitRequest";
CREATE UNIQUE INDEX "VisitRequest_ref_key" ON "VisitRequest"("ref");
CREATE INDEX "VisitRequest_requestStatus_idx" ON "VisitRequest"("requestStatus");
CREATE INDEX "VisitRequest_mrId_requestStatus_idx" ON "VisitRequest"("mrId", "requestStatus");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
