import { test } from "node:test";
import assert from "node:assert/strict";
import {
    dayKey, dayPresets, isDayOut, isTimeOut, keyTarget, monthCells, parseTypedDate, parseTypedTime,
    parseValue, pickInRange, rangePresets, timeSlots,
} from "./dates";

const day = (s: string) => parseValue(s)!;
const NOW = new Date(2026, 11, 7, 10, 20); // Monday 7 December 2026, 10:20

test("a plain day is read as a local day, never shifted", () => {
    assert.equal(dayKey(day("2026-12-08")), "2026-12-08");
    assert.equal(day("2026-12-08").getHours(), 0);
    assert.equal(parseValue(""), null);
    assert.equal(parseValue("n/a"), null);
});

test("typed dates", () => {
    for (const s of ["8/12/2026", "08-12-26", "08122026", "8.12.2026"]) assert.equal(dayKey(parseTypedDate(s, NOW)!), "2026-12-08", s);
    assert.equal(dayKey(parseTypedDate("8/12", NOW)!), "2026-12-08");
    for (const s of ["31/02/2026", "8/13/2026", "demain", "", "0/1/2026"]) assert.equal(parseTypedDate(s, NOW), null, s);
});

test("typed times", () => {
    const ok: Record<string, string> = { "14:30": "14:30", "14h30": "14:30", "14h": "14:00", "9": "09:00", "930": "09:30", "1430": "14:30" };
    for (const [raw, want] of Object.entries(ok)) assert.equal(parseTypedTime(raw), want, raw);
    for (const s of ["25:00", "12:75", "midi", "", "14h3"]) assert.equal(parseTypedTime(s), null, s);
});

test("past hours are closed today only", () => {
    const b = { min: NOW };
    assert.equal(isDayOut(day("2026-12-06"), b), true);
    assert.equal(isDayOut(day("2026-12-07"), b), false);
    assert.equal(isTimeOut(day("2026-12-07"), "10:15", b), true);
    assert.equal(isTimeOut(day("2026-12-07"), "10:30", b), false);
    assert.equal(isTimeOut(day("2026-12-08"), "08:00", b), false);
});

test("month grid is six Monday-first weeks", () => {
    const cells = monthCells(day("2026-12-15"));
    assert.equal(cells.length, 42);
    assert.equal(cells.findIndex(Boolean), 1); // 1 December 2026 is a Tuesday
    assert.equal(cells.filter(Boolean).length, 31);
});

test("arrow keys cross months", () => {
    assert.equal(dayKey(keyTarget("ArrowRight", day("2026-12-31"))!), "2027-01-01");
    assert.equal(dayKey(keyTarget("PageUp", day("2026-03-31"))!), "2026-02-28");
    assert.equal(keyTarget("a", day("2026-12-31")), null);
});

test("presets drop duplicates and closed days", () => {
    // On a Monday, next Monday is also "in 7 days".
    assert.deepEqual(dayPresets(NOW, {}).map((p) => p.label), ["Aujourd'hui", "Demain", "Lundi"]);
    assert.deepEqual(dayPresets(NOW, { max: day("2026-12-07") }).map((p) => p.label), ["Aujourd'hui", "Hier", "Il y a 7 jours"]);
});

test("a range can be picked in either direction, and one day twice is one day", () => {
    const a = day("2026-12-08");
    const b = day("2026-12-03");
    const open = pickInRange({ start: null, end: null }, a);
    assert.deepEqual(open, { start: a, end: null });
    assert.deepEqual(pickInRange(open, b), { start: b, end: a });
    assert.deepEqual(pickInRange(open, a), { start: a, end: a });
    assert.deepEqual(pickInRange({ start: b, end: a }, a), { start: a, end: null });
});

test("range presets stop at the last allowed day", () => {
    const month = rangePresets(NOW, { max: NOW }).find((p) => p.label === "Ce mois-ci")!;
    assert.equal(dayKey(month.start), "2026-12-01");
    assert.equal(dayKey(month.end), "2026-12-07");
});

test("slots cover the working day", () => {
    const s = timeSlots();
    assert.equal(s[0], "07:00");
    assert.equal(s.at(-1), "21:00");
    assert.equal(s.length, 57);
});
