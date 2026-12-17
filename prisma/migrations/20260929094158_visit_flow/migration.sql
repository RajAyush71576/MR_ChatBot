-- CreateTable
CREATE TABLE "Doctor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "department" TEXT,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Slot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "doctorId" TEXT NOT NULL,
    "startAt" DATETIME NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 30,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "booked" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Slot_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Staff" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "VisitRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ref" TEXT NOT NULL,
    "mrId" TEXT NOT NULL,
    "conversationId" TEXT,
    "doctorId" TEXT,
    "purpose" TEXT,
    "preferredDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COLLECTING',
    "closeReason" TEXT,
    "submittedAt" DATETIME,
    "reminderSentAt" DATETIME,
    "escalatedAt" DATETIME,
    "decidedAt" DATETIME,
    "decidedBy" TEXT,
    "slotId" TEXT,
    "code" TEXT,
    "codeStatus" TEXT,
    "checkedInAt" DATETIME,
    "checkedInBy" TEXT,
    "outcome" TEXT,
    "outcomeAskedAt" DATETIME,
    "outcomeReminderAt" DATETIME,
    "rescheduleCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VisitRequest_mrId_fkey" FOREIGN KEY ("mrId") REFERENCES "MR" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VisitRequest_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "VisitRequest_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "Slot" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StaffMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffId" TEXT,
    "phone" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'TEXT',
    "body" TEXT NOT NULL,
    "requestRef" TEXT,
    "waMessageId" TEXT,
    "deliveryStatus" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffMessage_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChatState" (
    "phone" TEXT NOT NULL PRIMARY KEY,
    "step" TEXT NOT NULL,
    "data" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "Slot_startAt_idx" ON "Slot"("startAt");

-- CreateIndex
CREATE UNIQUE INDEX "Slot_doctorId_startAt_key" ON "Slot"("doctorId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "Staff_phone_key" ON "Staff"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "VisitRequest_ref_key" ON "VisitRequest"("ref");

-- CreateIndex
CREATE UNIQUE INDEX "VisitRequest_code_key" ON "VisitRequest"("code");

-- CreateIndex
CREATE INDEX "VisitRequest_status_idx" ON "VisitRequest"("status");

-- CreateIndex
CREATE INDEX "VisitRequest_mrId_status_idx" ON "VisitRequest"("mrId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StaffMessage_waMessageId_key" ON "StaffMessage"("waMessageId");

-- CreateIndex
CREATE INDEX "StaffMessage_requestRef_idx" ON "StaffMessage"("requestRef");

-- CreateIndex
CREATE INDEX "StaffMessage_createdAt_idx" ON "StaffMessage"("createdAt");
