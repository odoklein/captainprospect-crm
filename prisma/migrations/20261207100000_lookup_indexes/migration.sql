-- Lookup indexes only, no column or table change. Safe to apply (or skip) at any time: no code
-- depends on them. Prisma migrate runs this in a transaction, so no CONCURRENTLY here; the four
-- tables are small, each statement takes a few milliseconds.

-- Opportunity had no index besides its id: read by contact on every qualified call, and by
-- company / contact when one is deleted (ON DELETE CASCADE).
CREATE INDEX IF NOT EXISTS "Opportunity_contactId_idx" ON "Opportunity"("contactId");
CREATE INDEX IF NOT EXISTS "Opportunity_companyId_idx" ON "Opportunity"("companyId");

-- "Missions of this SDR": the unique index starts with missionId and cannot serve it.
CREATE INDEX IF NOT EXISTS "SDRAssignment_sdrId_idx" ON "SDRAssignment"("sdrId");

-- The bell: the last 50 of a user, and how many are unread. They replace the index on userId
-- alone, and the one on isRead that was never used.
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_idx" ON "Notification"("userId", "isRead");
DROP INDEX IF EXISTS "Notification_userId_idx";
DROP INDEX IF EXISTS "Notification_isRead_idx";
