import { test } from "node:test";
import assert from "node:assert/strict";
import { grilleNotice } from "./notice";

const CTX = { missionId: "m 1", missionName: "Prospection PME", version: 3, actorName: "Claire Martin" };

test("notice: a proposal goes to the client, with a link to the portal page", () => {
    const n = grilleNotice("propose", CTX)!;
    assert.equal(n.audience, "client");
    assert.equal(n.link, "/client/portal/grille?mission=m%201");
    assert.match(n.message, /version 3/);
});

test("notice: an answer goes to the chefs de mission; a request carries the comment, shortened", () => {
    const ok = grilleNotice("accept", CTX)!;
    assert.equal(ok.audience, "managers");
    assert.equal(ok.link, "/manager/missions/m%201?tab=grille");
    assert.match(ok.message, /^Claire Martin a accepté la version 3/);

    const long = "x".repeat(400);
    const req = grilleNotice("requestChanges", { ...CTX, actorName: null, comment: long })!;
    assert.equal(req.type, "warning");
    assert.match(req.message, /^Le client demande des changements à la version 3 : « x+… »$/);
    assert.ok(req.message.length < 260);
});

test("notice: withdrawing tells nobody", () => {
    assert.equal(grilleNotice("withdraw", CTX), null);
});
