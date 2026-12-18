-- Sas (lot 1 of the Allô SDR proof chain, docs/plans/2026-12-14-allosdr-reseau.md):
-- one review per listening of a booked meeting (attempts for « à compléter »,
-- the follow-up of a final « non validé »), the SDR's appeal, the grille version
-- each meeting is judged on, and per-instance role labels. Additive.

-- CreateEnum
CREATE TYPE "SasVerdict" AS ENUM ('VALIDATED', 'TO_COMPLETE', 'NOT_VALIDATED');

-- CreateEnum
CREATE TYPE "SasFollowUp" AS ENUM ('COURTEOUS_MESSAGE', 'HAND_OVER');

-- CreateEnum
CREATE TYPE "SasReason" AS ENUM ('DECISION_MAKER', 'OFF_TARGET_COMPANY', 'NO_NEED', 'CONSENT_UNCERTAIN', 'NO_RECORDING_NOTICE', 'DUPLICATE', 'NO_RECORDING');

-- AlterTable
ALTER TABLE "Action" ADD COLUMN     "grilleId" TEXT;

-- AlterTable
ALTER TABLE "BrandSettings" ADD COLUMN     "roleLabels" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "SasReview" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "grilleId" TEXT,
    "round" INTEGER NOT NULL DEFAULT 1,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "verdict" "SasVerdict" NOT NULL,
    "reason" "SasReason",
    "criteria" JSONB NOT NULL DEFAULT '[]',
    "excerpt" TEXT,
    "excerptAt" INTEGER,
    "advice" TEXT,
    "reviewerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "completionNote" TEXT,
    "followUp" "SasFollowUp",
    "followUpAt" TIMESTAMP(3),
    "followUpById" TEXT,
    "followUpMessage" TEXT,

CONSTRAINT "SasReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SasAppeal" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "comment" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

CONSTRAINT "SasAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SasReview_reviewerId_createdAt_idx" ON "SasReview"("reviewerId", "createdAt");

-- CreateIndex
CREATE INDEX "SasReview_verdict_createdAt_idx" ON "SasReview"("verdict", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SasReview_actionId_round_attempt_key" ON "SasReview"("actionId", "round", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "SasAppeal_actionId_key" ON "SasAppeal"("actionId");

-- CreateIndex
CREATE INDEX "SasAppeal_decidedAt_requestedAt_idx" ON "SasAppeal"("decidedAt", "requestedAt");

-- AddForeignKey
ALTER TABLE "Action" ADD CONSTRAINT "Action_grilleId_fkey" FOREIGN KEY ("grilleId") REFERENCES "Grille"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasReview" ADD CONSTRAINT "SasReview_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "Action"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasReview" ADD CONSTRAINT "SasReview_grilleId_fkey" FOREIGN KEY ("grilleId") REFERENCES "Grille"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasReview" ADD CONSTRAINT "SasReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasReview" ADD CONSTRAINT "SasReview_followUpById_fkey" FOREIGN KEY ("followUpById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasAppeal" ADD CONSTRAINT "SasAppeal_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "Action"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SasAppeal" ADD CONSTRAINT "SasAppeal_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
