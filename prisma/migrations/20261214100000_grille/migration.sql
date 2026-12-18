-- Grille (lot 1 of the Allô SDR proof chain, docs/plans/2026-12-14-allosdr-reseau.md):
-- the written definition of a good meeting for a mission, one row per version,
-- with its criteria. Additive: no existing table changes.
-- CreateEnum
CREATE TYPE "GrilleStatus" AS ENUM ('DRAFT', 'PROPOSED', 'ACCEPTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "GrilleCriterionKind" AS ENUM ('MANDATORY', 'WISHED', 'EXCLUSION');

-- CreateTable
CREATE TABLE "Grille" (
    "id" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GrilleStatus" NOT NULL DEFAULT 'DRAFT',
    "target" JSONB NOT NULL DEFAULT '{}',
    "changeNote" TEXT,
    "createdById" TEXT,
    "proposedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "acceptedById" TEXT,
    "acceptedByName" TEXT,
    "changesRequestedAt" TIMESTAMP(3),
    "changesRequestedComment" TEXT,
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Grille_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GrilleCriterion" (
    "id" TEXT NOT NULL,
    "grilleId" TEXT NOT NULL,
    "kind" "GrilleCriterionKind" NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "guidance" TEXT,

    CONSTRAINT "GrilleCriterion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Grille_missionId_status_idx" ON "Grille"("missionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Grille_missionId_version_key" ON "Grille"("missionId", "version");

-- CreateIndex
CREATE INDEX "GrilleCriterion_grilleId_kind_position_idx" ON "GrilleCriterion"("grilleId", "kind", "position");

-- AddForeignKey
ALTER TABLE "Grille" ADD CONSTRAINT "Grille_missionId_fkey" FOREIGN KEY ("missionId") REFERENCES "Mission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grille" ADD CONSTRAINT "Grille_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Grille" ADD CONSTRAINT "Grille_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrilleCriterion" ADD CONSTRAINT "GrilleCriterion_grilleId_fkey" FOREIGN KEY ("grilleId") REFERENCES "Grille"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- At most one version being written or proposed, and one accepted version, per
-- mission. Prisma cannot express partial indexes; lib/grille/service.ts relies on them.
CREATE UNIQUE INDEX "Grille_one_open_per_mission" ON "Grille"("missionId") WHERE "status" IN ('DRAFT', 'PROPOSED');
CREATE UNIQUE INDEX "Grille_one_accepted_per_mission" ON "Grille"("missionId") WHERE "status" = 'ACCEPTED';
