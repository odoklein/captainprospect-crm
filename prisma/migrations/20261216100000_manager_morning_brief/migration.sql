-- « Brief du matin » of the Salle de pilotage: one row per morning (lib/manager-pilotage/brief).
CREATE TABLE "ManagerMorningBrief" (
    "id" TEXT NOT NULL,
    "briefDate" TEXT NOT NULL,
    "readDay" TEXT NOT NULL,
    "readFrom" TIMESTAMP(3) NOT NULL,
    "readTo" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "trigger" TEXT NOT NULL DEFAULT 'cron',
    "requestedById" TEXT,
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sections" JSONB,
    "slackText" TEXT,
    "stats" JSONB,
    "model" TEXT,
    "taileeRunId" TEXT,
    "slackPostedAt" TIMESTAMP(3),
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagerMorningBrief_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ManagerMorningBrief_briefDate_key" ON "ManagerMorningBrief"("briefDate");
CREATE INDEX "ManagerMorningBrief_status_heartbeatAt_idx" ON "ManagerMorningBrief"("status", "heartbeatAt");
