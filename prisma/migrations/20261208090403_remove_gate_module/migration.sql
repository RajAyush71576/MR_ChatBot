/*
  Warnings:

  - You are about to drop the column `checkedInAt` on the `Appointment` table. All the data in the column will be lost.
  - You are about to drop the column `checkedInBy` on the `Appointment` table. All the data in the column will be lost.
  - You are about to drop the column `code` on the `Appointment` table. All the data in the column will be lost.
  - You are about to drop the column `codeStatus` on the `Appointment` table. All the data in the column will be lost.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Appointment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "visitRequestId" TEXT NOT NULL,
    "selectedOptionId" TEXT,
    "pendingOptionId" TEXT,
    "pendingSelectedAt" DATETIME,
    "appointmentStatus" TEXT NOT NULL DEFAULT 'SELECTED_PENDING_APPROVAL',
    "pcApprovedAt" DATETIME,
    "pcApprovedBy" TEXT,
    "cancelReason" TEXT,
    "cancelledBy" TEXT,
    "cancelledAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Appointment_visitRequestId_fkey" FOREIGN KEY ("visitRequestId") REFERENCES "VisitRequest" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Appointment_selectedOptionId_fkey" FOREIGN KEY ("selectedOptionId") REFERENCES "AppointmentOption" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Appointment_pendingOptionId_fkey" FOREIGN KEY ("pendingOptionId") REFERENCES "AppointmentOption" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Appointment" ("appointmentStatus", "cancelReason", "cancelledAt", "cancelledBy", "createdAt", "id", "pcApprovedAt", "pcApprovedBy", "pendingOptionId", "pendingSelectedAt", "selectedOptionId", "updatedAt", "visitRequestId") SELECT "appointmentStatus", "cancelReason", "cancelledAt", "cancelledBy", "createdAt", "id", "pcApprovedAt", "pcApprovedBy", "pendingOptionId", "pendingSelectedAt", "selectedOptionId", "updatedAt", "visitRequestId" FROM "Appointment";
DROP TABLE "Appointment";
ALTER TABLE "new_Appointment" RENAME TO "Appointment";
CREATE UNIQUE INDEX "Appointment_visitRequestId_key" ON "Appointment"("visitRequestId");
CREATE INDEX "Appointment_appointmentStatus_idx" ON "Appointment"("appointmentStatus");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
