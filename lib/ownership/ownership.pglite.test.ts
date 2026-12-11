/**
 * Anti-doublon d'appels multi-SDR — the ten acceptance tests of the spec, on
 * real SQL (PGlite): npm run test:ownership
 */

import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

import {
    applyResult,
    claimCompany,
    guardResult,
    OwnershipError,
    readOwnership,
    releaseSdrFromMission,
    setPrimaryContact,
    transferCompanies,
    type Db,
} from "./core";
import { nextCompanyStatus, exitRoute } from "./status";
import { buildLiveCallbacksQuery } from "../callbacks/sql";

let pg: PGlite;

function wrap(conn: PGlite | Transaction, nested: boolean): Db {
    return {
        query: async <T,>(text: string, values: unknown[] = []) => (await conn.query<T>(text, values)).rows,
        tx: async <T,>(fn: (db: Db) => Promise<T>) =>
            nested ? fn(wrap(conn, true)) : (conn as PGlite).transaction((t) => fn(wrap(t, true))),
    };
}
const db = () => wrap(pg, false);

const alain = { id: "alain", role: "SDR" };
const julien = { id: "julien", role: "SDR" };
const marie = { id: "marie", role: "SDR" };
const manager = { id: "boss", role: "MANAGER" };

async function refused(p: Promise<unknown>, reason: string) {
    await assert.rejects(p, (e: unknown) => e instanceof OwnershipError && e.reason === reason);
}

before(async () => {
    pg = new PGlite();
    const migration = readFileSync(join(__dirname, "../../prisma/migrations/20261211100000_mission_company_ownership/migration.sql"), "utf8")
        .split(";")
        .filter((s) => !/ALTER TYPE|FOREIGN KEY/.test(s))
        .join(";");
    await pg.exec(`
        CREATE TABLE "User" (id text PRIMARY KEY, name text, role text NOT NULL, "isActive" boolean NOT NULL DEFAULT true);
        CREATE TABLE "SDRAssignment" ("sdrId" text, "missionId" text);
        CREATE TABLE "List" (id text PRIMARY KEY, "missionId" text NOT NULL);
        CREATE TABLE "Campaign" (id text PRIMARY KEY, "missionId" text NOT NULL);
        CREATE TABLE "Company" (id text PRIMARY KEY, "listId" text, "linkedFromId" text, "excludedAt" timestamptz);
        CREATE TABLE "Contact" (id text PRIMARY KEY, "companyId" text, "excludedAt" timestamptz);
        CREATE TABLE "TelephonyCall" (id text PRIMARY KEY, "sdrId" text, "companyId" text, "contactId" text, status text, "startedAt" timestamptz DEFAULT now());
        CREATE TABLE "Action" (id text PRIMARY KEY, "contactId" text, "companyId" text, "sdrId" text, "campaignId" text,
            result text, "createdAt" timestamptz, "callbackDate" timestamptz);
        CREATE TABLE "AuditEvent" (id text PRIMARY KEY, "actorId" text, "actorRole" text, action text, "entityType" text,
            "entityId" text, summary text, metadata jsonb, "createdAt" timestamptz);
        ${migration}
    `);
});

beforeEach(async () => {
    await pg.exec(`
        TRUNCATE "User", "SDRAssignment", "List", "Campaign", "Company", "Contact", "TelephonyCall", "Action", "AuditEvent", "MissionCompany";
        INSERT INTO "User" VALUES ('alain','Alain','SDR',true), ('julien','Julien','SDR',true), ('marie','Marie','SDR',true), ('boss','Boss','MANAGER',true);
        INSERT INTO "SDRAssignment" VALUES ('alain','m1'), ('julien','m1'), ('marie','m1');
        INSERT INTO "List" VALUES ('l1','m1');
        INSERT INTO "Campaign" VALUES ('camp1','m1');
        INSERT INTO "Company" (id, "listId") VALUES ('acme','l1'), ('beta','l1');
        INSERT INTO "Contact" (id, "companyId") VALUES ('olivier','acme'), ('florent','acme'), ('bob','beta');
    `);
});

test("1. two SDRs take the same company at once: only one gets it", async () => {
    const results = await Promise.allSettled([claimCompany(db(), alain, { companyId: "acme" }), claimCompany(db(), julien, { companyId: "acme" })]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const loser = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.equal((loser.reason as OwnershipError).reason, "owned_by_other");
    const row = await readOwnership(db(), "m1", "acme");
    assert.equal(row?.assignedSdrId, "alain");
});

test("opening a fiche locks it without taking it; a teammate waits, then may take it", async () => {
    const opened = await claimCompany(db(), alain, { companyId: "acme" }, { own: false });
    assert.equal(opened.assignedSdrId, null);
    assert.equal(opened.lockedById, "alain");
    await refused(claimCompany(db(), julien, { companyId: "acme" }), "locked");
    await pg.exec(`UPDATE "MissionCompany" SET "lockedUntil" = now() - interval '1 minute'`);
    const taken = await claimCompany(db(), julien, { companyId: "acme" });
    assert.equal(taken.assignedSdrId, "julien");
    // Now Alain's pane cannot even lock it.
    await refused(claimCompany(db(), alain, { companyId: "acme" }, { own: false }), "owned_by_other");
});

test("2. two SDRs call two different contacts of the same company: only one may", async () => {
    await claimCompany(db(), alain, { contactId: "olivier" });
    await refused(claimCompany(db(), julien, { contactId: "florent" }), "owned_by_other");
    // Another company is untouched.
    const other = await claimCompany(db(), julien, { contactId: "bob" });
    assert.equal(other.assignedSdrId, "julien");
});

test("3. a company set HS blocks every contact, even on a fiche opened before", async () => {
    // 11h51 — Alain: 19 employees, out of the ICP.
    await claimCompany(db(), alain, { contactId: "olivier" });
    const target = await guardResult(db(), alain, { contactId: "olivier", result: "HORS_CIBLE" });
    await pg.exec(`INSERT INTO "Action" VALUES ('hs1','olivier','acme','alain','camp1','HORS_CIBLE',now(),NULL)`);
    const { row, becameBlocking } = await applyResult(db(), alain, target, { result: "HORS_CIBLE", actionId: "hs1" });
    assert.equal(row.status, "HORS_CIBLE");
    assert.equal(becameBlocking, true);
    // 11h54 — Julien tries Florent: refused, and so is everyone else.
    await refused(claimCompany(db(), julien, { contactId: "florent" }), "hors_cible");
    await refused(claimCompany(db(), alain, { contactId: "florent" }), "hors_cible");
    await refused(claimCompany(db(), manager, { contactId: "florent" }), "hors_cible");
    await refused(guardResult(db(), alain, { contactId: "florent", result: "CALLBACK_REQUESTED" }), "hors_cible");
    // A later result can never reopen it.
    assert.equal(nextCompanyStatus("HORS_CIBLE", "MEETING_BOOKED"), "HORS_CIBLE");
});

test("4. a closed browser frees the lock, never the ownership", async () => {
    await claimCompany(db(), alain, { companyId: "acme" });
    await refused(claimCompany(db(), manager, { companyId: "acme" }), "locked");
    await pg.exec(`UPDATE "MissionCompany" SET "lockedUntil" = now() - interval '1 minute'`);
    // Lock expired: a manager can work it, a teammate still cannot take it.
    await claimCompany(db(), manager, { companyId: "acme" });
    await pg.exec(`UPDATE "MissionCompany" SET "lockedUntil" = now() - interval '1 minute'`);
    await refused(claimCompany(db(), julien, { companyId: "acme" }), "owned_by_other");
    const back = await claimCompany(db(), alain, { companyId: "acme" });
    assert.equal(back.assignedSdrId, "alain");
});

test("5. the lock cannot expire while a call is in progress", async () => {
    await claimCompany(db(), alain, { contactId: "olivier" });
    await pg.exec(`
        INSERT INTO "TelephonyCall" (id, "sdrId", "contactId", status) VALUES ('call1','alain','olivier','IN_PROGRESS');
        UPDATE "MissionCompany" SET "lockedUntil" = now() - interval '10 minutes';
    `);
    await refused(claimCompany(db(), manager, { companyId: "acme" }), "locked");
    await pg.exec(`UPDATE "TelephonyCall" SET status = 'COMPLETED'`);
    await claimCompany(db(), manager, { companyId: "acme" });
});

test("6. a new main contact is set without touching the owner or an HS status", async () => {
    await claimCompany(db(), alain, { contactId: "olivier" });
    const target = await guardResult(db(), alain, { contactId: "olivier", result: "ORIENTE_AUTRE_INTERLOCUTEUR" });
    const { row } = await applyResult(db(), alain, target, { result: "ORIENTE_AUTRE_INTERLOCUTEUR", primaryContactId: "florent" });
    assert.equal(row.primaryContactId, "florent");
    assert.equal(row.assignedSdrId, "alain");
    await refused(setPrimaryContact(db(), julien, "olivier"), "owned_by_other");
    await pg.exec(`UPDATE "MissionCompany" SET status = 'HORS_CIBLE'`);
    const after = await setPrimaryContact(db(), manager, "olivier");
    assert.equal(after.primaryContactId, "olivier");
    assert.equal(after.status, "HORS_CIBLE");
    assert.equal(after.assignedSdrId, "alain");
});

test("7 + 8. an SDR leaves: prospectable companies go back or move, HS stays HS", async () => {
    const statuses = ["NEW", "NO_RESPONSE", "CALLBACK", "INTERESTED", "MAIL", "MEETING", "HORS_CIBLE", "REFUS_DEFINITIF"];
    for (const [i, status] of statuses.entries()) {
        await pg.query(`INSERT INTO "Company" (id, "listId") VALUES ($1, 'l1')`, [`co${i}`]);
        await pg.query(
            `INSERT INTO "MissionCompany" (id, "missionId", "companyId", "assignedSdrId", status, "lockedById", "lockedUntil", "updatedAt")
             VALUES ($1, 'm1', $2, 'alain', $3, 'alain', now() + interval '1 minute', now())`,
            [`mc${i}`, `co${i}`, status],
        );
    }
    await pg.exec(`DELETE FROM "SDRAssignment" WHERE "sdrId" = 'alain'`);
    // Rights are gone at once, before any reassignment.
    await refused(claimCompany(db(), alain, { companyId: "co2" }), "not_on_mission");

    const summary = await releaseSdrFromMission(db(), manager, "m1", "alain");
    assert.equal(summary.returnedToPool, 2);
    assert.equal(summary.reassigned.length, 3);
    assert.equal(summary.kept, 3);
    // Interested first, and spread over the two remaining SDRs.
    assert.equal(summary.reassigned[0].status, "INTERESTED");
    assert.deepEqual(new Set(summary.reassigned.map((r) => r.toSdrId)), new Set(["julien", "marie"]));

    const rows = (await pg.query<{ companyId: string; assignedSdrId: string | null; status: string; lockedById: string | null }>(
        `SELECT "companyId", "assignedSdrId", status, "lockedById" FROM "MissionCompany" ORDER BY "companyId"`)).rows;
    const by = Object.fromEntries(rows.map((r) => [r.status, r]));
    assert.equal(by.NEW.assignedSdrId, null);
    assert.equal(by.NO_RESPONSE.assignedSdrId, null);
    assert.equal(by.MEETING.assignedSdrId, "alain");
    assert.equal(by.HORS_CIBLE.status, "HORS_CIBLE");
    assert.equal(by.REFUS_DEFINITIF.status, "REFUS_DEFINITIF");
    assert.ok(rows.every((r) => r.lockedById === null));
    assert.equal(exitRoute("HORS_CIBLE"), "keep");
});

test("9. a transferred callback keeps its date and history and reaches its new owner", async () => {
    await pg.exec(`
        INSERT INTO "Action" VALUES ('cb1','olivier','acme','alain','camp1','CALLBACK_REQUESTED','2026-12-01T10:00Z','2026-12-15T09:00Z');
        INSERT INTO "MissionCompany" (id, "missionId", "companyId", "assignedSdrId", status, "updatedAt") VALUES ('mcA','m1','acme','alain','CALLBACK',now());
    `);
    const result = await transferCompanies(db(), manager, { missionId: "m1", fromSdrId: "alain", toSdrId: "julien" });
    assert.equal(result.transferred, 1);
    const cb = (await pg.query<{ sdrId: string; callbackDate: Date }>(`SELECT "sdrId", "callbackDate" FROM "Action" WHERE id = 'cb1'`)).rows[0];
    assert.equal(cb.sdrId, "alain"); // history and Alain's stats untouched
    assert.equal(new Date(cb.callbackDate).toISOString(), "2026-12-15T09:00:00.000Z");

    const q = (sdrIds: string[]) => buildLiveCallbacksQuery({ sdrIds }, ["CALLBACK_REQUESTED"]);
    const forJulien = await pg.query<{ id: string }>(q(["julien"]).text, q(["julien"]).values as unknown[]);
    const forAlain = await pg.query<{ id: string }>(q(["alain"]).text, q(["alain"]).values as unknown[]);
    assert.deepEqual(forJulien.rows.map((r) => r.id), ["cb1"]);
    assert.deepEqual(forAlain.rows.map((r) => r.id), []);
});

test("10. an old fiche cannot overwrite a newer status", async () => {
    const opened = await claimCompany(db(), alain, { companyId: "acme" });
    // Alain's pane is left open in a forgotten tab; meanwhile a manager qualifies the company.
    await pg.exec(`UPDATE "MissionCompany" SET "lockedUntil" = now() - interval '1 minute'`);
    const target = await guardResult(db(), manager, { companyId: "acme", result: "INTERESTED" });
    await applyResult(db(), manager, target, { result: "INTERESTED" });
    await refused(guardResult(db(), alain, { companyId: "acme", result: "NO_RESPONSE", expectedVersion: opened.version }), "stale");
    // Reloaded fiche: accepted.
    const fresh = await readOwnership(db(), "m1", "acme");
    await guardResult(db(), alain, { companyId: "acme", result: "NO_RESPONSE", expectedVersion: fresh!.version });
    // Alain's own saves never make his fiche stale.
    const t2 = await guardResult(db(), alain, { companyId: "acme", result: "CALLBACK_REQUESTED", expectedVersion: fresh!.version });
    await applyResult(db(), alain, t2, { result: "CALLBACK_REQUESTED" });
    await guardResult(db(), alain, { companyId: "acme", result: "NO_RESPONSE", expectedVersion: fresh!.version });
});

test("HS cancels the company's pending callbacks and keeps them in the audit log", async () => {
    await pg.exec(`
        INSERT INTO "Action" VALUES ('cbF','florent','acme','alain','camp1','CALLBACK_REQUESTED','2026-12-01T10:00Z','2026-12-20T09:00Z');
        INSERT INTO "Action" VALUES ('hs2','olivier','acme','alain','camp1','HORS_CIBLE','2026-12-02T10:00Z',NULL);
    `);
    const target = await guardResult(db(), alain, { contactId: "olivier", result: "HORS_CIBLE" });
    const { cancelledCallbacks } = await applyResult(db(), alain, target, { result: "HORS_CIBLE", actionId: "hs2" });
    assert.deepEqual(cancelledCallbacks, ["cbF"]);
    const q = buildLiveCallbacksQuery({ sdrIds: ["alain"] }, ["CALLBACK_REQUESTED"]);
    assert.equal((await pg.query(q.text, q.values as unknown[])).rows.length, 0);
    const audit = (await pg.query<{ action: string }>(`SELECT action FROM "AuditEvent"`)).rows;
    assert.deepEqual(audit.map((a) => a.action), ["CALLBACKS_CANCELLED"]);
});

test("status rules", () => {
    assert.equal(nextCompanyStatus("INTERESTED", "NO_RESPONSE"), "INTERESTED");
    assert.equal(nextCompanyStatus("MEETING", "NO_RESPONSE"), "MEETING");
    assert.equal(nextCompanyStatus("MEETING", "MEETING_CANCELLED"), "INTERESTED");
    assert.equal(nextCompanyStatus("NEW", "RAPPEL"), "CALLBACK");
    assert.equal(nextCompanyStatus("CALLBACK", "REFUS_CATEGORIQUE"), "REFUS_DEFINITIF");
    assert.equal(nextCompanyStatus(null, "CONNECTION_SENT"), "NEW");
});
