import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, liveCallOf, liveMissions, mergeFeed, presenceCounts, presenceOf, sortLive, tallyActions, type FeedEvent, type LiveMember, type OpenCall } from "./live";
import type { TeamMember } from "./team";

// Wednesday 16 December 2026, 10:00 Paris (09:00 UTC).
const NOW = new Date("2026-12-16T09:00:00.000Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

function member(over: Partial<TeamMember> = {}): TeamMember {
    return {
        id: "s1",
        name: "Anaïs",
        status: "silent",
        silentMinutes: 22,
        mission: { id: "m1", name: "Acme" },
        blockEnd: 12 * 60,
        nextStart: null,
        calls: 10,
        expected: 14,
        dayQuota: 60,
        paceStatus: null,
        meetings: 0,
        lastActionMinute: null,
        ...over,
    };
}

const call = (over: Partial<OpenCall> = {}): OpenCall => ({ sdrId: "s1", status: "IN_PROGRESS", startedAt: ago(3), answeredAt: ago(2), label: "Acme SAS", ...over });

test("an open call wins over every other signal, with the talk time since it was answered", () => {
    const m = presenceOf({ member: member({ status: "online" }), call: call(), sessionSeenAt: ago(1), now: NOW });
    assert.equal(m.presence, "on_call");
    assert.equal(m.callSeconds, 120);
    assert.equal(m.ringing, false);
    assert.equal(m.callLabel, "Acme SAS");
});

test("a ringing call counts from its start and says it is ringing", () => {
    const m = presenceOf({ member: member(), call: call({ status: "RINGING", answeredAt: null, startedAt: ago(0.5) }), sessionSeenAt: null, now: NOW });
    assert.equal(m.presence, "on_call");
    assert.equal(m.ringing, true);
    assert.equal(m.callSeconds, 30);
});

test("a call started more than 2 h ago is a stuck row, not a live call", () => {
    assert.equal(liveCallOf([call({ startedAt: ago(130) })], "s1", NOW), null);
    const fresh = call({ startedAt: ago(5) });
    assert.equal(liveCallOf([call({ startedAt: ago(130) }), fresh, call({ sdrId: "s2" })], "s1", NOW), fresh);
});

test("an action under 15 min is « actif »; an open CRM session turns silence into « CRM ouvert »", () => {
    assert.equal(presenceOf({ member: member({ status: "online" }), call: null, sessionSeenAt: null, now: NOW }).presence, "active");
    const open = presenceOf({ member: member(), call: null, sessionSeenAt: ago(3), now: NOW });
    assert.equal(open.presence, "crm_open");
    assert.equal(open.silentMinutes, null);
    const stale = presenceOf({ member: member(), call: null, sessionSeenAt: ago(5), now: NOW });
    assert.equal(stale.presence, "silent");
    assert.equal(stale.silentMinutes, 22);
});

test("an absent SDR stays absent even with a session open", () => {
    assert.equal(presenceOf({ member: member({ status: "absent" }), call: null, sessionSeenAt: ago(1), now: NOW }).presence, "absent");
});

test("sort: silent first (longest silence), then on call, active, CRM open; counts per state", () => {
    const mk = (id: string, presence: LiveMember["presence"], extra: Partial<LiveMember> = {}): LiveMember => ({
        ...presenceOf({ member: member({ id, name: id }), call: null, sessionSeenAt: null, now: NOW }),
        presence,
        ...extra,
    });
    const team = sortLive([mk("d", "crm_open"), mk("a", "active"), mk("b", "silent", { silentMinutes: 10 }), mk("c", "silent", { silentMinutes: 40 }), mk("e", "on_call", { callSeconds: 5 })]);
    assert.deepEqual(team.map((m) => m.id), ["c", "b", "e", "a", "d"]);
    const counts = presenceCounts(team);
    assert.equal(counts.silent, 2);
    assert.equal(counts.on_call, 1);
    assert.equal(counts.done, 0);
});

test("missions: in a block now or acted on in the last 30 min; 60-min and day figures", () => {
    const team: LiveMember[] = [
        { ...presenceOf({ member: member({ id: "s1", name: "Anaïs", status: "online" }), call: null, sessionSeenAt: null, now: NOW }) },
        { ...presenceOf({ member: member({ id: "s2", name: "Bilel", status: "absent" }), call: null, sessionSeenAt: null, now: NOW }) },
        { ...presenceOf({ member: member({ id: "s3", name: "Chloé", status: "done" }), call: null, sessionSeenAt: null, now: NOW }) },
    ];
    const missions = new Map([
        ["m1", { name: "Acme", client: "Acme SA" }],
        ["m2", { name: "Bolt", client: null }],
        ["m3", { name: "Cargo", client: null }],
    ]);
    const actions = [
        { sdrId: "s1", missionId: "m1", channel: "CALL", result: "NO_RESPONSE", at: ago(5) },
        { sdrId: "s1", missionId: "m1", channel: "CALL", result: "INTERESTED", at: ago(20) },
        { sdrId: "s1", missionId: "m1", channel: "CALL", result: "MEETING_BOOKED", at: ago(90) },
        { sdrId: "s3", missionId: "m2", channel: "CALL", result: "NO_RESPONSE", at: ago(25) },
        { sdrId: "s3", missionId: "m3", channel: "CALL", result: "NO_RESPONSE", at: ago(45) },
    ];
    const live = liveMissions({ team, inBlockNow: new Map([["s1", "m1"], ["s2", "m3"]]), actions, missions, now: NOW });
    assert.deepEqual(live.map((m) => m.id), ["m1", "m2"]);
    const m1 = live[0];
    assert.equal(m1.calls60, 2);
    assert.equal(m1.reached60, 1);
    assert.equal(m1.callsToday, 3);
    assert.equal(m1.meetingsToday, 1);
    assert.deepEqual(m1.sdrs.map((s) => s.name), ["Anaïs"]);
    assert.equal(live[1].sdrs[0].name, "Chloé");
});

test("pulse tally: calls and reached on the CALL channel, RDV on any channel", () => {
    const t = tallyActions([
        { channel: "CALL", result: "NO_RESPONSE" },
        { channel: "CALL", result: "INTERESTED" },
        { channel: "CALL", result: "MEETING_BOOKED" },
        { channel: "EMAIL", result: "MEETING_BOOKED" },
    ]);
    assert.deepEqual(t, { calls: 3, reached: 2, meetings: 2 });
});

test("feed: newest first, one row per id, 20 at most", () => {
    const ev = (id: string, min: number): FeedEvent => ({ id, kind: "meeting", at: ago(min).toISOString(), sdr: null, label: id, href: null });
    const many = Array.from({ length: 30 }, (_, i) => ev(`e${i}`, i));
    const out = mergeFeed([ev("x", 50), ev("e0", 0)], many);
    assert.equal(out.length, 20);
    assert.equal(out[0].id, "e0");
    assert.equal(out.filter((e) => e.id === "e0").length, 1);
});

test("clock", () => {
    assert.equal(clock(5), "0:05");
    assert.equal(clock(125), "2:05");
    assert.equal(clock(3_725), "1 h 02");
});
