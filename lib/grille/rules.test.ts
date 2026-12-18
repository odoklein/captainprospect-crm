import { test } from "node:test";
import assert from "node:assert/strict";
import { draftFrom, nextVersionNumber, normalizeDraft, readinessIssues, refuseAction, versionInForce, type CriterionInput } from "./rules";

const M = (label: string): CriterionInput => ({ kind: "MANDATORY", label });
const TARGET = { sectors: ["Logiciel"], functions: ["Directeur commercial"], companySizes: ["50-250"], zones: ["Île-de-France"] };

test("normalize: trims, drops empties and duplicates in the target, numbers positions per kind", () => {
    const d = normalizeDraft({
        target: { sectors: [" Logiciel ", "logiciel", ""], functions: ["DAF"], notes: "  " },
        criteria: [M("  Décide de l'achat "), { kind: "WISHED", label: "Budget connu" }, M(""), M("Besoin exprimé"), { kind: "BOGUS" as "WISHED", label: "x" }],
        changeNote: "  ",
    });
    assert.deepEqual(d.target, { sectors: ["Logiciel"], companySizes: [], zones: [], functions: ["DAF"] });
    assert.deepEqual(
        d.criteria.map((c) => [c.kind, c.position, c.label]),
        [
            ["MANDATORY", 0, "Décide de l'achat"],
            ["WISHED", 0, "Budget connu"],
            ["MANDATORY", 1, "Besoin exprimé"],
        ],
    );
    assert.equal(d.changeNote, null);
});

test("ready: a target and three to six mandatory criteria", () => {
    const three = normalizeDraft({ target: TARGET, criteria: [M("a"), M("b"), M("c")] });
    assert.deepEqual(readinessIssues(three), []);
    const two = normalizeDraft({ target: TARGET, criteria: [M("a"), M("b")] });
    assert.match(readinessIssues(two).join(), /de 3 à 6 critères obligatoires \(2/);
    const seven = normalizeDraft({ target: TARGET, criteria: ["a", "b", "c", "d", "e", "f", "g"].map(M) });
    assert.match(readinessIssues(seven).join(), /\(7/);
    const empty = normalizeDraft({ target: null, criteria: [] });
    assert.equal(readinessIssues(empty).length, 3);
});

test("ready: the same criterion twice is refused, whatever the case", () => {
    const d = normalizeDraft({ target: TARGET, criteria: [M("Décideur"), M("décideur"), M("c")] });
    assert.match(readinessIssues(d).join(), /« décideur » figure deux fois/);
});

test("who moves what: the client accepts, only a chef de mission writes", () => {
    assert.equal(refuseAction("edit", "DRAFT", "MANAGER"), null);
    assert.equal(refuseAction("propose", "DRAFT", "MANAGER"), null);
    assert.equal(refuseAction("accept", "PROPOSED", "CLIENT"), null);
    assert.equal(refuseAction("requestChanges", "PROPOSED", "CLIENT"), null);
    assert.equal(refuseAction("withdraw", "PROPOSED", "MANAGER"), null);
    assert.match(refuseAction("accept", "PROPOSED", "MANAGER")!, /Seul le client/);
    assert.match(refuseAction("edit", "DRAFT", "CLIENT")!, /chef de mission/);
    assert.match(refuseAction("edit", "DRAFT", "SDR")!, /chef de mission/);
    assert.match(refuseAction("edit", "PROPOSED", "MANAGER")!, /Retirez la proposition/);
    assert.match(refuseAction("accept", "DRAFT", "CLIENT")!, /pas encore été proposée/);
    assert.match(refuseAction("propose", null, "MANAGER")!, /Aucune version/);
});

test("version in force: the last one accepted on or before the call, superseded or not", () => {
    const d = (s: string) => new Date(s);
    const versions = [
        { version: 1, status: "SUPERSEDED" as const, acceptedAt: d("2026-12-01T10:00:00Z") },
        { version: 2, status: "ACCEPTED" as const, acceptedAt: d("2026-12-10T10:00:00Z") },
        { version: 3, status: "PROPOSED" as const, acceptedAt: null },
    ];
    assert.equal(versionInForce(versions, d("2026-11-30T00:00:00Z")), null, "no grille signed yet");
    assert.equal(versionInForce(versions, d("2026-12-01T10:00:00Z"))?.version, 1, "accepted at that very moment");
    assert.equal(versionInForce(versions, d("2026-12-09T23:59:00Z"))?.version, 1);
    assert.equal(versionInForce(versions, d("2026-12-14T00:00:00Z"))?.version, 2);
});

test("next version and a draft copied from the accepted one", () => {
    assert.equal(nextVersionNumber([]), 1);
    assert.equal(nextVersionNumber([{ version: 2 }, { version: 5 }]), 6);
    const copy = draftFrom({
        target: TARGET,
        criteria: [
            { kind: "EXCLUSION", label: "Clients existants", guidance: null, position: 0 },
            { kind: "MANDATORY", label: "b", guidance: null, position: 1 },
            { kind: "MANDATORY", label: "a", guidance: "écouter la fin", position: 0 },
        ],
    });
    assert.deepEqual(
        copy.criteria.map((c) => c.label),
        ["a", "b", "Clients existants"],
    );
    assert.equal(copy.changeNote, null);
});
