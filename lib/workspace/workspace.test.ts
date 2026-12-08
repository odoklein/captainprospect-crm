import { test } from "node:test";
import assert from "node:assert/strict";
import { isReached, statusFamily } from "./status-family";
import { EMPTY_REACH, isFinished, listStock, paceLabel } from "../lists/stock";
import { boardEntry, isLive, sortBoard, type MissionPulseRow } from "../missions/board";

test("status family: category first, then the built-in code, then a quiet default", () => {
    assert.equal(statusFamily("CUSTOM_RDV", "RDV_PRIS"), "positive");
    assert.equal(statusFamily("NOT_INTERESTED", null), "negative");
    assert.equal(statusFamily("NO_RESPONSE"), "noreach");
    assert.equal(statusFamily("CALLBACK_REQUESTED", "RAPPEL"), "pending");
    // A refusal is never an alert: red is kept for what someone must act on.
    assert.notEqual(statusFamily("NOT_INTERESTED", "REFUS"), "alert");
    assert.equal(statusFamily("SOMETHING_NEW"), "negative");
    assert.equal(isReached("NO_RESPONSE"), false);
    assert.equal(isReached("MEETING_BOOKED"), true);
});

test("list stock: treated, still reachable, dead, and days at the current pace", () => {
    const s = listStock({ prospects: 1000, treated: 300, toCall: 350, emailOnly: 50, excluded: 20 }, 140);
    assert.deepEqual([s.treated, s.reachable, s.dead], [300, 400, 300]);
    assert.equal(s.treatedPct, 30);
    assert.equal(s.daysLeft, 20); // 400 prospects at 20 actions a day
    assert.equal(paceLabel(s.daysLeft), "≈ 3 sem.");

    const idle = listStock({ ...EMPTY_REACH, prospects: 50, toCall: 50 }, 0);
    assert.equal(idle.daysLeft, null);
    assert.equal(paceLabel(idle.daysLeft), "");

    const done = listStock({ ...EMPTY_REACH, prospects: 80, treated: 60 }, 10);
    assert.deepEqual([done.reachable, done.dead, done.daysLeft], [0, 20, 0]);
    assert.equal(isFinished(done), true);

    const empty = listStock(EMPTY_REACH, 0);
    assert.equal(empty.treatedPct, null);
    assert.equal(isFinished(empty), false);
});

const NOW = Date.parse("2026-11-26T10:00:00Z");
const row = (over: Partial<MissionPulseRow>): MissionPulseRow => ({
    id: "m",
    name: "Mission",
    client: null,
    channels: ["CALL"],
    status: "ACTIVE",
    targetMeetings: 40,
    startDate: "2026-11-01T00:00:00Z",
    endDate: "2026-12-31T00:00:00Z",
    meetings: 17,
    today: { actions: 0, reached: 0, meetings: 0 },
    sdrs: [{ id: "s", name: "Camille", lastActionAt: null }],
    activeLists: 2,
    readyLists: 2,
    ...over,
});

test("mission board: the mission that needs the manager comes first", () => {
    const nobody = boardEntry(row({ id: "a", name: "A", sdrs: [] }), NOW);
    const behind = boardEntry(row({ id: "b", name: "B", meetings: 2 }), NOW);
    const onTrack = boardEntry(row({ id: "c", name: "C" }), NOW);
    const paused = boardEntry(row({ id: "d", name: "D", status: "PAUSED" }), NOW);
    assert.equal(nobody.verdict.label, "Personne dessus");
    assert.equal(behind.verdict.label, "En retard");
    assert.equal(paused.verdict.label, "En pause");
    assert.deepEqual(sortBoard([paused, onTrack, behind, nobody]).map((e) => e.row.id), ["a", "b", "c", "d"]);
    assert.equal(nobody.next.kind, "assign");
});

test("an SDR is « on it » for 15 minutes after their last action", () => {
    assert.equal(isLive({ id: "s", name: "C", lastActionAt: new Date(NOW - 5 * 60_000).toISOString() }, NOW), true);
    assert.equal(isLive({ id: "s", name: "C", lastActionAt: new Date(NOW - 20 * 60_000).toISOString() }, NOW), false);
    assert.equal(isLive({ id: "s", name: "C", lastActionAt: null }, NOW), false);
});
