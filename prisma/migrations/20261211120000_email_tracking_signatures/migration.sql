-- CreateEnum
CREATE TYPE "EmailEventType" AS ENUM ('OPEN', 'CLICK');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailSignature" TEXT,
ADD COLUMN     "jobTitle" TEXT;

-- AlterTable
ALTER TABLE "Mission" ADD COLUMN     "emailSignature" TEXT,
ADD COLUMN     "emailSignatureLogoUrl" TEXT,
ADD COLUMN     "trackEmailOpens" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Email" ADD COLUMN     "firstHumanOpenAt" TIMESTAMP(3),
ADD COLUMN     "humanClickCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "humanOpenCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MissionEmailTemplate" ADD COLUMN     "triggerResult" TEXT;

-- CreateTable
CREATE TABLE "EmailEvent" (
    "id" TEXT NOT NULL,
    "emailId" TEXT NOT NULL,
    "type" "EmailEventType" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "url" TEXT,
    "userAgent" TEXT,
    "ipHash" TEXT,
    "isMachine" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,

    CONSTRAINT "EmailEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MissionSenderProfile" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mailboxId" TEXT,
    "displayName" TEXT,
    "title" TEXT,
    "phone" TEXT,
    "signature" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MissionSenderProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduledEmail" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT NOT NULL,
    "sentById" TEXT NOT NULL,
    "missionId" TEXT,
    "contactId" TEXT,
    "companyId" TEXT,
    "templateId" TEXT,
    "to" TEXT[],
    "subject" TEXT NOT NULL,
    "bodyHtml" TEXT NOT NULL,
    "sendAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "emailId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailEvent_emailId_at_idx" ON "EmailEvent"("emailId", "at");

-- CreateIndex
CREATE INDEX "EmailEvent_at_idx" ON "EmailEvent"("at");

-- CreateIndex
CREATE INDEX "MissionSenderProfile_userId_idx" ON "MissionSenderProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MissionSenderProfile_missionId_userId_key" ON "MissionSenderProfile"("missionId", "userId");

-- CreateIndex
CREATE INDEX "ScheduledEmail_status_sendAt_idx" ON "ScheduledEmail"("status", "sendAt");

-- CreateIndex
CREATE INDEX "ScheduledEmail_sentById_status_idx" ON "ScheduledEmail"("sentById", "status");

-- CreateIndex
CREATE INDEX "ScheduledEmail_contactId_idx" ON "ScheduledEmail"("contactId");

-- CreateIndex
CREATE INDEX "ScheduledEmail_companyId_idx" ON "ScheduledEmail"("companyId");

-- AddForeignKey
ALTER TABLE "EmailEvent" ADD CONSTRAINT "EmailEvent_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "Email"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionSenderProfile" ADD CONSTRAINT "MissionSenderProfile_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionSenderProfile" ADD CONSTRAINT "MissionSenderProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionSenderProfile" ADD CONSTRAINT "MissionSenderProfile_mailboxId_fkey" FOREIGN KEY ("mailboxId") REFERENCES "Mailbox"("id") ON DELETE SET NULL ON UPDATE CASCADE;

