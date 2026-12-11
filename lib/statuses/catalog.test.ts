import assert from "node:assert/strict";
import test from "node:test";
import { ACTION_RESULT_VALUES } from "@/lib/actions/action-result";
import { outcomeOf } from "@/lib/manager-home/outcomes";
import { statusFamily } from "@/lib/workspace/status-family";
import { callStatus, CALL_STATUSES, canonicalStatus, codesOfStatus, foldStatusCounts, loggableCode, OTHER_RESULTS, RESULT_LABELS, STATUS_FILTER_OPTIONS } from "./catalog";

test("thirteen statuses, keys 1 to 9, 0, M for « Mauvais interlocuteur », O for « Orienté », S for « Géré par le siège », with distinct names", () => {
    assert.deepEqual(CALL_STATUSES.map((s) => s.key), ["1", "2", "M", "O", "3", "4", "5", "6", "7", "8", "9", "S", "0"]);
    assert.equal(new Set(CALL_STATUSES.map((s) => s.label)).size, 13);
    assert.equal(new Set(STATUS_FILTER_OPTIONS.map((o) => o.label)).size, STATUS_FILTER_OPTIONS.length);
});

test("every stored result has a label, and one place only", () => {
    const placed = [...CALL_STATUSES.flatMap((s) => codesOfStatus(s.code)), ...Object.keys(OTHER_RESULTS)];
    assert.equal(new Set(placed).size, placed.length);
    assert.deepEqual([...placed].sort(), [...ACTION_RESULT_VALUES].sort());
    for (const code of ACTION_RESULT_VALUES) assert.ok(RESULT_LABELS[code], code);
});

test("an older code counts in the same family as the status that replaced it", () => {
    for (const code of ACTION_RESULT_VALUES) {
        assert.equal(outcomeOf(code), outcomeOf(canonicalStatus(code)), `outcomeOf ${code}`);
        assert.equal(statusFamily(code), statusFamily(canonicalStatus(code)), `statusFamily ${code}`);
    }
});

test("an older client's code is stored as the current one; « Barrage » and « Mauvais interlocuteur » stay apart", () => {
    assert.equal(loggableCode("RELANCE"), "CALLBACK_REQUESTED");
    assert.equal(loggableCode("NOT_INTERESTED"), "REFUS");
    assert.equal(loggableCode("BAD_CONTACT"), "BAD_CONTACT");
    assert.equal(callStatus("BAD_CONTACT")?.label, "Mauvais interlocuteur");
    assert.equal(loggableCode("MAUVAIS_INTERLOCUTEUR"), "BAD_CONTACT");
    assert.equal(callStatus("BARRAGE_SECRETAIRE")?.code, "BARRAGE_STANDARD");
    assert.equal(loggableCode("MEETING_CANCELLED"), null);
    assert.equal(loggableCode("N_IMPORTE_QUOI"), null);
});

test("counts add up by status", () => {
    assert.deepEqual(foldStatusCounts({ RAPPEL: 2, RELANCE: 1, CALLBACK_REQUESTED: 4, NO_RESPONSE: 5 }), { CALLBACK_REQUESTED: 7, NO_RESPONSE: 5 });
});
