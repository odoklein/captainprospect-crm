import assert from "node:assert/strict";
import { test } from "node:test";
import { liveTableAnswer } from "./live-table";
import { mergeLiveRows } from "./live-table-merge";

const row = (id: string, day: number, note = "") => ({ id, createdAt: `2026-12-0${day}T10:00:00.000Z`, note });

test("first call sends everything, then only what changed", () => {
    const first = [row("c", 3), row("b", 2), row("a", 1)];
    const a1 = liveTableAnswer(first, null);
    assert.ok(a1.full);

    const same = liveTableAnswer(first, a1.version);
    assert.deepEqual(same, { version: a1.version, full: false, changed: [], removed: [] });

    // d added, b edited, a deleted
    const second = [row("d", 4), row("c", 3), row("b", 2, "edited")];
    const a2 = liveTableAnswer(second, a1.version);
    assert.ok(!a2.full);
    assert.deepEqual(a2.changed.map((r) => r.id), ["d", "b"]);
    assert.deepEqual(a2.removed, ["a"]);
    assert.deepEqual(mergeLiveRows(first, a2.changed, a2.removed), second);
});

test("an unknown version gets the full table", () => {
    assert.ok(liveTableAnswer([row("a", 1)], "forgotten").full);
});

test("rows with the same date keep the server's order", () => {
    const rows = [row("b", 1), row("a", 1)];
    assert.deepEqual(mergeLiveRows([rows[1]], [rows[0]], []).map((r) => r.id), ["b", "a"]);
});
