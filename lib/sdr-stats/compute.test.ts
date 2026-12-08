import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMyStats, type CallRow } from "./compute";

const at = (iso: string, result = "NO_RESPONSE", cancelled = false): CallRow => ({ createdAt: new Date(iso), result, cancelled });
// Tuesday 8 December 2026, 15:00 in Paris.
const NOW = new Date("2026-12-08T14:00:00Z");

test("the week runs Monday to Friday and compares with the same stretch of last week", () => {
    const s = computeMyStats("week", NOW, [
        at("2026-12-07T08:00:00Z"),
        at("2026-12-08T09:00:00Z", "MEETING_BOOKED"),
        at("2026-12-08T09:30:00Z", "MEETING_BOOKED", true),
        at("2026-12-01T09:00:00Z", "REFUS"),
        // Last Tuesday after 15:00, and last Friday: not reached yet this week.
        at("2026-12-01T16:00:00Z"),
        at("2026-12-04T09:00:00Z"),
    ]);
    assert.equal(s.series.length, 5);
    assert.deepEqual(s.series.map((p) => p.calls), [1, 2, 0, 0, 0]);
    assert.deepEqual(s.current, { calls: 3, joined: 2, meetings: 1 }, "a cancelled RDV is a call, not a RDV");
    assert.equal(s.byResult.MEETING_BOOKED, 1);
    assert.deepEqual(s.previous, { calls: 1, joined: 1, meetings: 0 });
    assert.equal(s.today, "2026-12-08");
});

test("days are Paris days", () => {
    // 23:30 UTC on Sunday is already Monday in Paris.
    const s = computeMyStats("week", NOW, [at("2026-12-06T23:30:00Z")]);
    assert.equal(s.series[0].calls, 1);
});

test("a month is compared with the month before, even when it is shorter", () => {
    const s = computeMyStats("month", new Date("2027-03-31T10:00:00Z"), [at("2027-02-28T09:00:00Z"), at("2027-03-01T09:00:00Z")]);
    assert.equal(s.series.length, 31);
    assert.equal(s.previousSeries.length, 28);
    assert.equal(s.current.calls, 1);
    assert.equal(s.previous.calls, 1);
});

test("twelve weeks, one point a week, across the clock change", () => {
    const s = computeMyStats("quarter", NOW, [at("2026-09-21T08:00:00Z"), at("2026-12-08T08:00:00Z")]);
    assert.equal(s.series.length, 12);
    assert.equal(s.previousSeries.length, 12);
    assert.equal(s.series[0].calls, 1);
    assert.equal(s.series[11].calls, 1);
});
