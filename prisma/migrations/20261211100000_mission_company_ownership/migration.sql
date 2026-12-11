-- Anti-doublon d'appels multi-SDR (lib/ownership): one owner per company and
-- mission, a short technical lock around each call, the company's status in the
-- mission (HORS_CIBLE blocks every contact) and its main contact.
ALTER TYPE "ActionResult" ADD VALUE IF NOT EXISTS 'ORIENTE_AUTRE_INTERLOCUTEUR';

CREATE TABLE "MissionCompany" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "assignedSdrId" TEXT,
    "primaryContactId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "lockedById" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "assignedAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3),
    "nextActionAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MissionCompany_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MissionCompany_missionId_companyId_key" ON "MissionCompany"("missionId", "companyId");
CREATE INDEX "MissionCompany_missionId_assignedSdrId_idx" ON "MissionCompany"("missionId", "assignedSdrId");
CREATE INDEX "MissionCompany_companyId_idx" ON "MissionCompany"("companyId");

ALTER TABLE "MissionCompany" ADD CONSTRAINT "MissionCompany_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MissionCompany" ADD CONSTRAINT "MissionCompany_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
