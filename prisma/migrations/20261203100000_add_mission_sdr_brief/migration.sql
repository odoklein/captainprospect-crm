-- Mission brief for the SDRs: written by managers on the mission page, read on
-- the SDR calling page (« Brief »). Plain text with light formatting.
ALTER TABLE "Mission" ADD COLUMN "sdrBrief" TEXT;
ALTER TABLE "Mission" ADD COLUMN "sdrBriefUpdatedAt" TIMESTAMP(3);
ALTER TABLE "Mission" ADD COLUMN "sdrBriefUpdatedById" TEXT;
ALTER TABLE "Mission" ADD CONSTRAINT "Mission_sdrBriefUpdatedById_fkey" FOREIGN KEY ("sdrBriefUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
