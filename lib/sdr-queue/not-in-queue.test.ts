/**
 * Why a known number is missing from the SDR queue:
 *     npx tsx --test lib/sdr-queue/not-in-queue.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { explainNotInQueue, type NotInQueueCandidate } from "./not-in-queue";

const cand = (over: Partial<NotInQueueCandidate> = {}): NotInQueueCandidate => ({
    contactId: "c1",
    callerName: "Mikael Rajon",
    companyName: "VALORITY",
    missionId: "m1",
    missionName: "Mission A",
    listName: "Liste 1",
    missionActive: true,
    excluded: false,
    ...over,
});

test("an excluded prospect is reported as such, before anything else", () => {
    const [hit] = explainNotInQueue([cand({ excluded: true, missionActive: false })], ["m1"]);
    assert.equal(hit.reason, "excluded");
});

test("an inactive mission or list comes next", () => {
    assert.equal(explainNotInQueue([cand({ missionActive: false })], ["m1"])[0].reason, "mission_inactive");
});

test("a mission outside today's planning is explained for an SDR", () => {
    const [hit] = explainNotInQueue([cand()], ["m2"]);
    assert.equal(hit.reason, "not_planned");
    assert.match(hit.message, /planning du jour/);
});

test("no planning rule (null) never says not_planned", () => {
    assert.equal(explainNotInQueue([cand()], null)[0].reason, "paused_or_filtered");
});

test("a switchboard number is labelled by its company, and the list is capped", () => {
    const hits = explainNotInQueue([cand({ callerName: null }), cand(), cand(), cand()], null);
    assert.equal(hits.length, 3);
    assert.equal(hits[0].label, "VALORITY");
});
