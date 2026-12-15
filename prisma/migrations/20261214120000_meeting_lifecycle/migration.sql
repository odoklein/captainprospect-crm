-- RDV lifecycle (lib/meetings/status.ts, lib/meetings/lifecycle.ts).
-- 1. MeetingEvent: one line per change of an RDV's status.
-- 2. Rows whose fields contradict each other are made consistent.
-- 3. Repeat saves of one RDV (same prospect, same mission, within 15 minutes)
--    are cancelled as "double_booking"; their notes move to the first row.
-- No row is deleted. Every change made here is logged in MeetingEvent (actor SYSTEM).

-- CreateTable
CREATE TABLE "MeetingEvent" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeetingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MeetingEvent_actionId_createdAt_idx" ON "MeetingEvent"("actionId", "createdAt");

-- CreateIndex
CREATE INDEX "MeetingEvent_toStatus_createdAt_idx" ON "MeetingEvent"("toStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "MeetingEvent" ADD CONSTRAINT "MeetingEvent_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "Action"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── 2. Consistent fields ────────────────────────────────────────────────────

-- A SAS refusal used to leave the result "booked": it is now a cancelled result
-- with the reason "sas_refused" (or the reason given), so a raw count of booked
-- RDVs no longer counts it.
WITH fixed AS (
    UPDATE "Action"
    SET "result" = 'MEETING_CANCELLED',
        "cancellationReason" = COALESCE("cancellationReason", CASE WHEN "confirmedAt" IS NULL THEN 'sas_refused' ELSE 'other' END)
    WHERE "result" = 'MEETING_BOOKED' AND "confirmationStatus" = 'CANCELLED'
    RETURNING "id", "cancellationReason"
)
INSERT INTO "MeetingEvent" ("id", "actionId", "fromStatus", "toStatus", "actorRole", "reason")
SELECT 'mev_fix_' || "id", "id", NULL,
       CASE WHEN "cancellationReason" = 'sas_refused' THEN 'REFUSED' ELSE 'CANCELLED' END,
       'SYSTEM', 'migration: champs mis en cohérence'
FROM fixed;

-- A cancelled result is cancelled in the SAS too.
UPDATE "Action"
SET "confirmationStatus" = 'CANCELLED'
WHERE "result" = 'MEETING_CANCELLED' AND "confirmationStatus" <> 'CANCELLED';

-- ── 3. Repeat saves of one RDV ──────────────────────────────────────────────

CREATE TEMP TABLE "_rdv_dup" AS
SELECT d."id" AS "dupId",
       (SELECT k."id"
          FROM "Action" k
         WHERE k."result" = 'MEETING_BOOKED'
           AND k."campaignId" = d."campaignId"
           AND (k."companyId" = d."companyId" OR k."contactId" = d."contactId")
           AND k."createdAt" < d."createdAt"
           AND d."createdAt" - k."createdAt" <= interval '15 minutes'
         ORDER BY k."createdAt"
         LIMIT 1) AS "keepId"
  FROM "Action" d
 WHERE d."result" = 'MEETING_BOOKED';

DELETE FROM "_rdv_dup" WHERE "keepId" IS NULL;
-- A row kept for one group may itself repeat an earlier one: follow it to the first.
UPDATE "_rdv_dup" x SET "keepId" = y."keepId" FROM "_rdv_dup" y WHERE x."keepId" = y."dupId";

-- The first row gets the notes it lacks, and the slot and format if it had none.
UPDATE "Action" k
SET "note" = NULLIF(CONCAT_WS(E'\n',
        CASE WHEN k."note" ~ '^(RDV planifié via calendrier|Rendez-vous planifié)' THEN NULL ELSE k."note" END,
        agg."notes"), ''),
    "callbackDate" = COALESCE(k."callbackDate", agg."slot"),
    "meetingType" = COALESCE(k."meetingType", agg."mtype"),
    "meetingCategory" = COALESCE(k."meetingCategory", agg."mcat")
FROM (
    SELECT x."keepId",
           STRING_AGG(DISTINCT d."note", E'\n') FILTER (
               WHERE d."note" IS NOT NULL AND d."note" !~ '^(RDV planifié via calendrier|Rendez-vous planifié)'
           ) AS "notes",
           MIN(d."callbackDate") AS "slot",
           MIN(d."meetingType") AS "mtype",
           MIN(d."meetingCategory") AS "mcat"
      FROM "_rdv_dup" x JOIN "Action" d ON d."id" = x."dupId"
     GROUP BY x."keepId"
) agg
WHERE k."id" = agg."keepId";

-- The call recorded on a repeat moves to the first row when that one has none.
UPDATE "TelephonyCall" t
SET "actionId" = x."keepId"
FROM "_rdv_dup" x
WHERE t."actionId" = x."dupId"
  AND NOT EXISTS (SELECT 1 FROM "TelephonyCall" o WHERE o."actionId" = x."keepId");

INSERT INTO "MeetingEvent" ("id", "actionId", "fromStatus", "toStatus", "actorRole", "reason")
SELECT 'mev_dup_' || a."id", a."id",
       CASE a."confirmationStatus" WHEN 'PENDING' THEN 'BOOKED' ELSE 'CONFIRMED' END,
       'CANCELLED', 'SYSTEM', 'migration: doublon de ' || x."keepId"
FROM "_rdv_dup" x JOIN "Action" a ON a."id" = x."dupId";

UPDATE "Action" a
SET "result" = 'MEETING_CANCELLED',
    "confirmationStatus" = 'CANCELLED',
    "cancellationReason" = 'double_booking',
    "confirmationUpdatedAt" = CURRENT_TIMESTAMP
FROM "_rdv_dup" x
WHERE a."id" = x."dupId";

DROP TABLE "_rdv_dup";
