import assert from "node:assert/strict";
import { test } from "node:test";
import { computeMyStats, onTimeCallbacks, type CallRow } from "./compute";
import { isKeptMeeting, personKey } from "./rules";

const at = (iso: string, result = "NO_RESPONSE", cancelled = false): CallRow => ({ createdAt: new Date(iso), result, cancelled });
const call = (iso: string, result: string, extra: Partial<CallRow> = {}): CallRow => ({ createdAt: new Date(iso), result, ...extra });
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
    assert.equal(s.current.calls, 3);
    assert.equal(s.current.joined, 2);
    assert.equal(s.current.meetings, 1, "a cancelled RDV is a call, not a RDV");
    assert.equal(s.byResult.MEETING_BOOKED, 1);
    assert.equal(s.previous.calls, 1);
    assert.equal(s.previous.joined, 1);
    assert.equal(s.previous.meetings, 0);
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

test("rows written without a call never count", () => {
    const s = computeMyStats("week", NOW, [
        call("2026-12-08T09:00:00Z", "HORS_CIBLE", { contactId: "a", noCall: true }),
        call("2026-12-08T09:05:00Z", "MEETING_BOOKED", { contactId: "b", noCall: true }),
        call("2026-12-08T09:10:00Z", "INTERESTED", { contactId: "c" }),
    ]);
    assert.equal(s.current.calls, 1);
    assert.equal(s.current.joined, 1);
    assert.equal(s.current.meetings, 0);
    assert.equal(s.current.peopleJoined, 1);
    assert.deepEqual(s.byResult, { INTERESTED: 1 });
    assert.equal(s.hours.reduce((n, h) => n + h.calls, 0), 1);
});

test("people are counted once, calls each time; a RDV by email is a RDV, not a call", () => {
    const s = computeMyStats("week", NOW, [
        call("2026-12-07T08:00:00Z", "INTERESTED", { contactId: "a", companyId: "x" }),
        call("2026-12-07T09:00:00Z", "CALLBACK_REQUESTED", { contactId: "a", companyId: "x" }),
        call("2026-12-07T10:00:00Z", "NO_RESPONSE", { contactId: "b" }),
        // Company-level call: the company is the person.
        call("2026-12-07T11:00:00Z", "REFUS", { companyId: "y" }),
        call("2026-12-08T08:00:00Z", "MEETING_BOOKED", { contactId: "a", channel: "EMAIL" }),
        // Refused at the SAS: not kept.
        call("2026-12-08T08:30:00Z", "MEETING_BOOKED", { contactId: "c", confirmationStatus: "CANCELLED" }),
    ]);
    assert.equal(s.current.calls, 5);
    assert.equal(s.current.joined, 4, "INTERESTED, CALLBACK, REFUS, and the refused RDV call");
    assert.equal(s.current.peopleJoined, 3, "a, the company y, c");
    assert.equal(s.current.meetings, 1);
    assert.equal(s.current.peopleToMeeting, 1);
    assert.equal(s.byResult.MEETING_CANCELLED, 1);
    assert.equal(s.byResult.MEETING_BOOKED, undefined, "the email RDV is not a call");
});

test("a kept RDV is MEETING_BOOKED and not refused at the SAS", () => {
    assert.equal(isKeptMeeting({ result: "MEETING_BOOKED", confirmationStatus: "PENDING" }), true);
    assert.equal(isKeptMeeting({ result: "MEETING_BOOKED", confirmationStatus: "CANCELLED" }), false);
    assert.equal(isKeptMeeting({ result: "MEETING_CANCELLED", confirmationStatus: "CONFIRMED" }), false);
    assert.equal(personKey(null, null), null);
    assert.equal(personKey("a", "x"), "contact:a");
});

test("today: Paris day, one point an hour from 8 h to 19 h, against the same weekday last week", () => {
    const s = computeMyStats("today", NOW, [
        call("2026-12-08T08:15:00Z", "INTERESTED", { contactId: "a" }), // 9:15 Paris
        call("2026-12-08T08:40:00Z", "NO_RESPONSE", { contactId: "b" }),
        call("2026-12-07T15:00:00Z", "INTERESTED", { contactId: "c" }), // yesterday: out
        call("2026-12-01T08:10:00Z", "REFUS", { contactId: "d" }), // last Tuesday 9:10
        call("2026-12-01T15:30:00Z", "REFUS", { contactId: "e" }), // last Tuesday 16:30: later than now
    ]);
    assert.equal(s.granularity, "hour");
    assert.equal(s.series.length, 12);
    assert.equal(s.series[0].label, "8 h");
    assert.equal(s.series[1].calls, 2);
    assert.equal(s.current.calls, 2);
    assert.equal(s.previous.calls, 1);
    assert.equal(s.previousSeries.length, 8, "8 h to 15 h: stops at the hour it is now");
    assert.deepEqual(s.hours, [{ hour: 9, calls: 2, joined: 1 }]);
});

test("today stretches the hours to an early call", () => {
    const s = computeMyStats("today", NOW, [call("2026-12-08T06:30:00Z", "NO_RESPONSE")]); // 7:30 Paris
    assert.equal(s.series[0].label, "7 h");
    assert.equal(s.series[0].calls, 1);
});

test("a callback is held when the next action comes at most 30 minutes after its time", () => {
    const now = new Date("2026-12-08T14:00:00Z");
    const cb = (id: string, set: string, due: string) => ({ createdAt: new Date(set), callbackDate: new Date(due), contactId: id, companyId: null });
    const r = onTimeCallbacks(
        [
            cb("a", "2026-12-07T09:00:00Z", "2026-12-08T09:00:00Z"), // called 9:20: held
            cb("b", "2026-12-07T09:00:00Z", "2026-12-08T09:00:00Z"), // called 10:00: late
            cb("c", "2026-12-07T09:00:00Z", "2026-12-08T09:00:00Z"), // never called: missed
            cb("d", "2026-12-07T09:00:00Z", "2026-12-08T13:50:00Z"), // due 10 min ago, nothing yet: not judged
            cb("e", "2026-12-07T09:00:00Z", "2026-12-09T09:00:00Z"), // not due: not judged
            { createdAt: new Date("2026-12-07T09:00:00Z"), callbackDate: new Date("2026-12-08T09:00:00Z"), contactId: null, companyId: "y" }, // company, called early: held
        ],
        [
            { createdAt: new Date("2026-12-08T09:20:00Z"), contactId: "a", companyId: null },
            { createdAt: new Date("2026-12-08T10:00:00Z"), contactId: "b", companyId: null },
            { createdAt: new Date("2026-12-08T08:00:00Z"), contactId: "z", companyId: "y" },
            // Before the callback was set: not a follow-up.
            { createdAt: new Date("2026-12-07T08:00:00Z"), contactId: "c", companyId: null },
        ],
        now,
    );
    assert.deepEqual(r, { onTime: 2, judged: 4 });
});

test("callbacks and no-shows reach the payload; nothing to judge stays empty", () => {
    const empty = computeMyStats("week", NOW, []);
    assert.deepEqual(empty.callbacks, { onTime: 0, judged: 0 });
    assert.deepEqual(empty.noShows, { noShow: 0, withFeedback: 0 });
    const s = computeMyStats("week", NOW, [], {
        callbacks: [
            { createdAt: new Date("2026-12-07T09:00:00Z"), callbackDate: new Date("2026-12-08T09:00:00Z"), contactId: "a", companyId: null },
            // Set last week: outside the period.
            { createdAt: new Date("2026-12-01T09:00:00Z"), callbackDate: new Date("2026-12-02T09:00:00Z"), contactId: "b", companyId: null },
        ],
        followUps: [{ createdAt: new Date("2026-12-08T09:10:00Z"), contactId: "a", companyId: null }],
        meetingOutcomes: ["NO_SHOW", "POSITIVE", "NEUTRAL"],
    });
    assert.deepEqual(s.callbacks, { onTime: 1, judged: 1 });
    assert.deepEqual(s.noShows, { noShow: 1, withFeedback: 3 });
});
