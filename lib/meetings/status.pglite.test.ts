/**
 * RDV status and counts: the TypeScript rule, its SQL twin and the clean-up
 * migration, on real SQL (PGlite):
 *     npm run test:meetings
 */

import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

import { canMoveMeeting, legacyWriteFor, meetingStatusOf, meetingStatusSql, type MeetingStatus } from "./status";
import { RDV_COUNT_STATUSES, rdvSql, type RdvCount } from "./count";
import { mergeSameRdvNote } from "./sameRdvNote";

let pg: PGlite;

before(async () => {
    pg = new PGlite();
    await pg.exec(`
        CREATE TABLE "Action" (
            id text PRIMARY KEY, "campaignId" text, "companyId" text, "contactId" text, "sdrId" text,
            result text NOT NULL, "confirmationStatus" text NOT NULL DEFAULT 'PENDING',
            "confirmedAt" timestamptz, "confirmationUpdatedAt" timestamptz, "cancellationReason" text,
            note text, "callbackDate" timestamptz, "meetingType" text, "meetingCategory" text,
            "createdAt" timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE "MeetingFeedback" (id text PRIMARY KEY, "actionId" text UNIQUE, outcome text NOT NULL, "outOfScopeAt" timestamptz);
        CREATE TABLE "TelephonyCall" (id text PRIMARY KEY, "actionId" text UNIQUE);
    `);
});

// Every combination of the stored facts.
const RESULTS = ["MEETING_BOOKED", "MEETING_CANCELLED", "CALLBACK_REQUESTED"];
const CONFS = ["PENDING", "CONFIRMED", "CANCELLED"];
const CONFIRMED_AT = [null, "2026-12-01T10:00:00Z"];
const REASONS = [null, "sas_refused", "by_mistake"];
const FEEDBACK: ({ outcome: string; outOfScopeAt: string | null } | null)[] = [
    null,
    { outcome: "POSITIVE", outOfScopeAt: null },
    { outcome: "NO_SHOW", outOfScopeAt: null },
    { outcome: "NO_SHOW", outOfScopeAt: "2026-12-05T10:00:00Z" },
];
const combos = RESULTS.flatMap((result) =>
    CONFS.flatMap((confirmationStatus) =>
        CONFIRMED_AT.flatMap((confirmedAt) =>
            REASONS.flatMap((cancellationReason) => FEEDBACK.map((meetingFeedback) => ({ result, confirmationStatus, confirmedAt, cancellationReason, meetingFeedback }))),
        ),
    ),
);

test("status: the readings that matter", () => {
    const s = (o: Partial<Parameters<typeof meetingStatusOf>[0]>) => meetingStatusOf({ result: "MEETING_BOOKED", confirmationStatus: "PENDING", ...o });
    assert.equal(s({}), "BOOKED");
    assert.equal(s({ confirmationStatus: "CONFIRMED" }), "CONFIRMED");
    assert.equal(s({ confirmationStatus: "CONFIRMED", meetingFeedback: { outcome: "NEGATIVE" } }), "HELD");
    assert.equal(s({ confirmationStatus: "CONFIRMED", meetingFeedback: { outcome: "NO_SHOW" } }), "NO_SHOW");
    assert.equal(s({ confirmationStatus: "CONFIRMED", meetingFeedback: { outcome: "NO_SHOW", outOfScopeAt: new Date() } }), "CLOSED");
    // Old SAS refusal (result left booked) and the new one.
    assert.equal(s({ confirmationStatus: "CANCELLED" }), "REFUSED");
    assert.equal(s({ result: "MEETING_CANCELLED", confirmationStatus: "CANCELLED", cancellationReason: "sas_refused" }), "REFUSED");
    // Cancelled wins over a stale confirmation (old « Re-confirmer » bug).
    assert.equal(s({ result: "MEETING_CANCELLED", confirmationStatus: "CONFIRMED" }), "CANCELLED");
    assert.equal(s({ result: "CALLBACK_REQUESTED" }), null);
});

test("status: the SQL CASE agrees with meetingStatusOf on every combination", async () => {
    for (const [i, c] of combos.entries()) {
        await pg.query(
            `INSERT INTO "Action" (id, result, "confirmationStatus", "confirmedAt", "cancellationReason") VALUES ($1, $2, $3, $4, $5)`,
            [`c${i}`, c.result, c.confirmationStatus, c.confirmedAt, c.cancellationReason],
        );
        if (c.meetingFeedback) {
            await pg.query(`INSERT INTO "MeetingFeedback" (id, "actionId", outcome, "outOfScopeAt") VALUES ($1, $1, $2, $3)`, [`c${i}`, c.meetingFeedback.outcome, c.meetingFeedback.outOfScopeAt]);
        }
    }
    const rows = (await pg.query<{ id: string; s: string | null }>(`SELECT a.id, ${meetingStatusSql()} AS s FROM "Action" a LEFT JOIN "MeetingFeedback" f ON f."actionId" = a.id WHERE a.id LIKE 'c%'`)).rows;
    const byId = new Map(rows.map((r) => [r.id, r.s]));
    combos.forEach((c, i) => assert.equal(byId.get(`c${i}`) ?? null, meetingStatusOf(c), JSON.stringify(c)));
});

test("counts: the SQL conditions match the statuses they name", async () => {
    const kinds: RdvCount[] = ["pris", "valides", "retenus"];
    for (const kind of kinds) {
        const rows = (await pg.query<{ id: string }>(`SELECT a.id FROM "Action" a LEFT JOIN "MeetingFeedback" f ON f."actionId" = a.id WHERE a.id LIKE 'c%' AND ${rdvSql(kind)}`)).rows;
        const got = new Set(rows.map((r) => r.id));
        combos.forEach((c, i) => {
            const st = meetingStatusOf(c);
            assert.equal(got.has(`c${i}`), st !== null && RDV_COUNT_STATUSES[kind].includes(st), `${kind} ${JSON.stringify(c)}`);
        });
    }
});

test("transitions: who may do what", () => {
    const can = (from: MeetingStatus | null, to: MeetingStatus, role: Parameters<typeof canMoveMeeting>[2]) => canMoveMeeting(from, to, role);
    assert.ok(can("BOOKED", "CONFIRMED", "SYSTEM"));
    assert.ok(!can("BOOKED", "CONFIRMED", "SDR"), "only the SAS validates");
    assert.ok(can("BOOKED", "REFUSED", "MANAGER"));
    assert.ok(!can("BOOKED", "REFUSED", "SDR"));
    assert.ok(can("CONFIRMED", "CANCELLED", "CLIENT"));
    assert.ok(!can("BOOKED", "CANCELLED", "CLIENT"), "the client never saw it");
    assert.ok(can("NO_SHOW", "CONFIRMED", "SDR"), "rebooking an absence");
    assert.ok(!can("CANCELLED", "CONFIRMED", "SDR"));
    assert.ok(can("CANCELLED", "CONFIRMED", "MANAGER"));
    assert.ok(!can("CONFIRMED", "BOOKED", "MANAGER"), "nobody sends an RDV back to the SAS");
});

test("legacy write: each status is stored the way it is read back", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const current = { confirmedAt: new Date("2026-12-10T10:00:00Z"), confirmedById: "boss", cancellationReason: null };
    for (const to of ["BOOKED", "CONFIRMED", "REFUSED", "CANCELLED"] as const) {
        const w = legacyWriteFor(to, current, { actorId: "u1", reason: "by_mistake", now });
        assert.equal(meetingStatusOf({ ...w, meetingFeedback: null }), to);
    }
    const refused = legacyWriteFor("REFUSED", current, { actorId: "boss", now });
    assert.equal(refused.result, "MEETING_CANCELLED", "a refusal is not counted as booked by old readers");
});

test("migration: repeat saves are cancelled once, notes kept, nothing deleted", async () => {
    await pg.exec(`
        INSERT INTO "Action" (id, "campaignId", "companyId", result, "confirmationStatus", "confirmedAt", note, "callbackDate", "meetingType", "createdAt") VALUES
        ('h1','camp','hudson','MEETING_BOOKED','PENDING',NULL,'RDV planifié via calendrier','2026-12-18 10:00+00','VISIO','2026-12-14 11:01:01+00'),
        ('h2','camp','hudson','MEETING_BOOKED','PENDING',NULL,'Agenda de M. Hichem','2026-12-18 10:00+00','VISIO','2026-12-14 11:01:07+00'),
        ('h3','camp','hudson','MEETING_BOOKED','PENDING',NULL,'Cyril Ragonet','2026-12-18 10:00+00',NULL,'2026-12-14 11:01:36+00'),
        ('a1','camp','amphi','MEETING_BOOKED','CONFIRMED','2026-07-17','RDV planifié via calendrier: {}',NULL,NULL,'2026-07-17 08:23:15+00'),
        ('a2','camp','amphi','MEETING_BOOKED','CONFIRMED','2026-07-17','RDV planifié via calendrier: {}','2026-08-03 12:00+00','TELEPHONIQUE','2026-07-17 08:26:49+00'),
        ('b1','camp','bras','MEETING_BOOKED','CONFIRMED','2026-11-19','R1','2026-11-20 15:00+00',NULL,'2026-11-19 15:02+00'),
        ('b2','camp','bras','MEETING_BOOKED','CONFIRMED','2026-11-20','R2','2026-11-23 14:00+00',NULL,'2026-11-20 09:23+00'),
        ('r1','camp','refused','MEETING_BOOKED','CANCELLED',NULL,'x','2026-12-20 10:00+00',NULL,'2026-12-01 10:00+00');
        INSERT INTO "TelephonyCall" (id, "actionId") VALUES ('call-h2','h2');
    `);
    await pg.exec(readFileSync(join(__dirname, "../../prisma/migrations/20261214120000_meeting_lifecycle/migration.sql"), "utf8"));

    const row = async (id: string) => (await pg.query<Record<string, unknown>>(`SELECT * FROM "Action" WHERE id = $1`, [id])).rows[0];
    assert.equal((await row("h1")).result, "MEETING_BOOKED");
    assert.equal((await row("h1")).note, "Agenda de M. Hichem\nCyril Ragonet");
    for (const id of ["h2", "h3", "a2"]) {
        const r = await row(id);
        assert.equal(r.result, "MEETING_CANCELLED", id);
        assert.equal(r.cancellationReason, "double_booking", id);
    }
    assert.equal((await row("a1")).meetingType, "TELEPHONIQUE", "the first row gets the format it lacked");
    assert.ok((await row("a1")).callbackDate, "and the slot");
    assert.equal((await row("b2")).result, "MEETING_BOOKED", "18 h apart with another slot: a real second meeting");
    assert.equal((await row("r1")).result, "MEETING_CANCELLED");
    assert.equal((await row("r1")).cancellationReason, "sas_refused");
    const call = (await pg.query<{ actionId: string }>(`SELECT "actionId" FROM "TelephonyCall" WHERE id = 'call-h2'`)).rows[0];
    assert.equal(call.actionId, "h1", "the recorded call follows the RDV");
    const events = (await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "MeetingEvent"`)).rows[0].n;
    assert.ok(events >= 4, "every change is logged");
    assert.equal((await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "Action" WHERE id IN ('h1','h2','h3','a1','a2','b1','b2','r1')`)).rows[0].n, 8);
});

test("note merge still keeps the SDR's words", () => {
    assert.equal(mergeSameRdvNote("RDV planifié via calendrier", "Démo vendredi"), "Démo vendredi");
});
