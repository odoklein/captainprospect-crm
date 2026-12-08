import { test } from "node:test";
import assert from "node:assert/strict";
import { changeLog, changedLines, checkChange, isDay, parisToday, previousVersion, renderMissionMemory, sectionStates, type MemoryChange } from "./logic";

const change = (section: MemoryChange["section"], version: number, effectiveOn: string, content = `${section} v${version}`): MemoryChange => ({
    id: `${section}-${version}`,
    section,
    version,
    content,
    note: null,
    effectiveOn,
    createdAt: `${effectiveOn}T09:00:00.000Z`,
    authorName: "Marie",
});

const CHANGES = [change("ciblage", 1, "2026-09-01"), change("ciblage", 2, "2026-10-12"), change("ciblage", 3, "2027-01-04"), change("objectifs", 1, "2026-09-01")];
const of = (today: string, id: string) => sectionStates(CHANGES, today).find((s) => s.section.id === id)!;

test("five cards, always in the same order", () => {
    assert.deepEqual(sectionStates([], "2026-12-08").map((s) => s.section.id), ["objectifs", "ciblage", "discours", "criteres", "resultats"]);
});

test("the current version is the last one already in effect; a later one is planned", () => {
    const s = of("2026-12-08", "ciblage");
    assert.equal(s.current?.version, 2);
    assert.equal(s.planned?.version, 3);
    assert.equal(s.latest?.version, 3);
    assert.equal(of("2027-01-04", "ciblage").current?.version, 3, "in effect on its own day");
    assert.equal(of("2027-01-04", "ciblage").planned, null);
});

test("the log runs from the latest day and filters by card", () => {
    assert.equal(changeLog(CHANGES)[0].id, "ciblage-3");
    assert.deepEqual(changeLog(CHANGES, "objectifs").map((c) => c.id), ["objectifs-1"]);
    assert.equal(previousVersion(CHANGES, CHANGES[1])?.version, 1);
    assert.equal(previousVersion(CHANGES, CHANGES[0]), null);
});

test("changed lines ignore bullets and what stayed", () => {
    assert.deepEqual(changedLines("- PME\n- Lyon", "• ETI\nLyon"), { removed: ["PME"], added: ["ETI"] });
});

test("a draft needs a new text and a day that does not precede the last version", () => {
    const latest = CHANGES[1];
    assert.deepEqual(checkChange({ section: "ciblage", content: "ETI", note: "", effectiveOn: "2026-10-12" }, latest), {});
    assert.ok(checkChange({ section: "ciblage", content: " ", note: "", effectiveOn: "2026-10-12" }, latest).content);
    assert.match(checkChange({ section: "ciblage", content: "ciblage v2", note: "", effectiveOn: "2026-10-12" }, latest).content!, /v2/);
    assert.match(checkChange({ section: "ciblage", content: "ETI", note: "", effectiveOn: "2026-10-01" }, latest).effectiveOn!, /12 oct\. 2026/);
    assert.ok(checkChange({ section: "ciblage", content: "ETI", note: "", effectiveOn: "" }, null).effectiveOn);
});

test("days: real calendar days only, read in Paris", () => {
    assert.equal(isDay("2026-02-30"), false);
    assert.equal(isDay("2026-02-28"), true);
    assert.equal(parisToday(new Date("2026-12-08T23:30:00Z")), "2026-12-09");
});

test("the model reads the version in effect and the planned one, never the old ones", () => {
    const text = renderMissionMemory(CHANGES, "2026-12-08");
    assert.match(text, /Ciblage & ICP \(v2/);
    assert.match(text, /À partir du 4 janv\. 2027 \(v3\)/);
    assert.ok(!text.includes("ciblage v1"));
    assert.equal(renderMissionMemory([], "2026-12-08"), "");
});
