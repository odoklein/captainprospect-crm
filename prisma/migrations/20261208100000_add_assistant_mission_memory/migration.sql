-- Captain AI, versioned mission memory: one row per version of one of the five
-- cards of a client folder (objectifs, ciblage, discours, criteres, resultats).
-- Additive and idempotent: a re-run is harmless, and the app keeps working
-- while this is not applied (the Mémoire tab says so). Physical name carries the
-- AssistantProjet prefix because a sister app shares the production database.

-- CreateTable
CREATE TABLE IF NOT EXISTS "AssistantProjetFolderChange" (
    "id" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "note" TEXT,
    "effectiveOn" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantProjetFolderChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AssistantProjetFolderChange_folderId_section_version_key" ON "AssistantProjetFolderChange"("folderId", "section", "version");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "AssistantProjetFolderChange" ADD CONSTRAINT "AssistantProjetFolderChange_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "AssistantProjetFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    ALTER TABLE "AssistantProjetFolderChange" ADD CONSTRAINT "AssistantProjetFolderChange_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
