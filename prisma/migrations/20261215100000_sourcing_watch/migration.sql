-- Saved sourcing searches re-run on a schedule (« veilles »).
CREATE TABLE "SourcingWatch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "sources" TEXT[],
    "sentence" TEXT,
    "missionId" TEXT,
    "cadence" TEXT NOT NULL DEFAULT 'weekly',
    "createdById" TEXT NOT NULL,
    "knownKeys" JSONB NOT NULL DEFAULT '[]',
    "newLeads" JSONB NOT NULL DEFAULT '[]',
    "newCount" INTEGER NOT NULL DEFAULT 0,
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourcingWatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SourcingWatch_createdById_idx" ON "SourcingWatch"("createdById");
