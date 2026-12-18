/**
 * The grille migration, applied as written on an in-process Postgres.
 *     npm run test:grille
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

let pg: PGlite;
const MIGRATION = join(__dirname, "..", "..", "prisma", "migrations", "20261214100000_grille", "migration.sql");

const insert = (id: string, mission: string, version: number, status: string) =>
    pg.query(`INSERT INTO "Grille" (id, "missionId", version, status, "updatedAt") VALUES ($1, $2, $3, $4::"GrilleStatus", now())`, [id, mission, version, status]);

async function refused(p: Promise<unknown>, re: RegExp) {
    await assert.rejects(p, (e: Error) => re.test(e.message));
}

before(async () => {
    pg = new PGlite();
    await pg.exec(`
        CREATE TABLE "Mission" (id text PRIMARY KEY);
        CREATE TABLE "User" (id text PRIMARY KEY);
        INSERT INTO "Mission" VALUES ('m1'), ('m2');
        INSERT INTO "User" VALUES ('u1');
    `);
    await pg.exec(readFileSync(MIGRATION, "utf8"));
});
after(() => pg.close());

test("migration applies on its own and starts empty", async () => {
    const { rows } = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM "Grille"`);
    assert.equal(rows[0].n, 0);
});

test("one open version per mission; another mission is independent", async () => {
    await insert("g1", "m1", 1, "DRAFT");
    await refused(insert("g2", "m1", 2, "PROPOSED"), /Grille_one_open_per_mission/);
    await insert("g3", "m2", 1, "DRAFT");
});

test("version numbers are unique per mission", async () => {
    await refused(insert("g4", "m1", 1, "SUPERSEDED"), /Grille_missionId_version_key/);
});

test("accepting supersedes first, as the service does; the reverse order is refused", async () => {
    await pg.query(`UPDATE "Grille" SET status = 'ACCEPTED', "acceptedAt" = now() WHERE id = 'g1'`);
    await insert("g5", "m1", 2, "PROPOSED");
    await refused(pg.query(`UPDATE "Grille" SET status = 'ACCEPTED' WHERE id = 'g5'`), /Grille_one_accepted_per_mission/);
    await pg.transaction(async (tx) => {
        await tx.query(`UPDATE "Grille" SET status = 'SUPERSEDED', "supersededAt" = now() WHERE "missionId" = 'm1' AND status = 'ACCEPTED'`);
        await tx.query(`UPDATE "Grille" SET status = 'ACCEPTED', "acceptedAt" = now() WHERE id = 'g5'`);
    });
    const { rows } = await pg.query<{ id: string; status: string }>(`SELECT id, status FROM "Grille" WHERE "missionId" = 'm1' ORDER BY version`);
    assert.deepEqual(rows, [
        { id: "g1", status: "SUPERSEDED" },
        { id: "g5", status: "ACCEPTED" },
    ]);
});

test("criteria go with their version; a mission takes its grilles with it", async () => {
    await pg.query(`INSERT INTO "GrilleCriterion" (id, "grilleId", kind, position, label) VALUES ('c1', 'g5', 'MANDATORY', 0, 'Décide de l''achat')`);
    await refused(pg.query(`INSERT INTO "GrilleCriterion" (id, "grilleId", kind, position, label) VALUES ('c2', 'g5', 'MAYBE', 0, 'x')`), /invalid input value for enum/);
    await pg.query(`DELETE FROM "Mission" WHERE id = 'm1'`);
    const { rows } = await pg.query<{ n: number }>(`SELECT (SELECT count(*) FROM "Grille" WHERE "missionId" = 'm1')::int + (SELECT count(*) FROM "GrilleCriterion")::int AS n`);
    assert.equal(rows[0].n, 0);
});
