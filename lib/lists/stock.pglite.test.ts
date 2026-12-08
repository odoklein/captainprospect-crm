/**
 * « Reste à appeler », executed on an in-process Postgres.
 *     npm run test:import
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { listReachSql } from "./stock-sql";
import { EMPTY_REACH, isFinished, listStock, paceLabel } from "./stock";

let pg: PGlite;
const run = async (ids: string[]) => {
    const sql = listReachSql(ids);
    const { rows } = await pg.query<Record<string, unknown>>(sql.text, sql.values as unknown[]);
    return new Map(rows.map(({ list_id, ...r }) => [list_id as string, r]));
};

before(async () => {
    pg = new PGlite();
    await pg.exec(`
        CREATE TABLE "Company" (id text PRIMARY KEY, "listId" text, phone text, "customData" jsonb, "excludedAt" timestamp);
        CREATE TABLE "Contact" (id text PRIMARY KEY, "companyId" text, phone text, email text, "excludedAt" timestamp);
        CREATE TABLE "Action" (id text PRIMARY KEY, "contactId" text, "companyId" text);
        INSERT INTO "Company" VALUES
            ('phones-only','A','0102030405',NULL,NULL), ('second-number','A','','{"additionalPhones":["0203040506"]}',NULL),
            ('silent','A',NULL,NULL,NULL), ('called','A','0304050607',NULL,NULL),
            ('switchboard','B','0405060708',NULL,NULL), ('bare','B',NULL,NULL,NULL), ('stop','B','0506070809',NULL,now());
        INSERT INTO "Contact" VALUES
            ('via-company','switchboard',NULL,NULL,NULL), ('done','switchboard','0611111111',NULL,NULL),
            ('mail','bare',NULL,'a@b.fr',NULL), ('nothing','bare',' ','',NULL),
            ('refused','bare','0622222222',NULL,now()), ('refused2','stop','0633333333',NULL,NULL);
        INSERT INTO "Action" VALUES ('1',NULL,'called'), ('2','done','switchboard'), ('3','done','switchboard');
    `);
});
after(() => pg.close());

test("stock: a list of companies with phones is not empty", async () => {
    assert.deepEqual((await run(["A", "B"])).get("A"), { prospects: 4, treated: 1, to_call: 2, email_only: 0, excluded: 0 });
});

test("stock: contacts go through the switchboard, « ne plus contacter » never counts", async () => {
    assert.deepEqual((await run(["A", "B"])).get("B"), { prospects: 6, treated: 1, to_call: 1, email_only: 1, excluded: 2 });
});

test("stock: finished means nobody left, not « nothing imported »", () => {
    assert.equal(isFinished(listStock(EMPTY_REACH, 0)), false);
    assert.equal(isFinished(listStock({ ...EMPTY_REACH, prospects: 10, treated: 9 }, 5)), true);
    const s = listStock({ prospects: 100, treated: 30, toCall: 50, emailOnly: 10, excluded: 4 }, 70);
    assert.deepEqual([s.reachable, s.dead, s.treatedPct, s.daysLeft, paceLabel(s.daysLeft)], [60, 10, 30, 6, "≈ 6 j"]);
    assert.equal(listStock({ ...EMPTY_REACH, prospects: 5, toCall: 5 }, 0).daysLeft, null);
});
