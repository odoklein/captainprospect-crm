import { test } from "node:test";
import assert from "node:assert/strict";
import { describeDiff, diffGrilles, isEmptyDiff } from "./diff";
import { contentOf, readTarget, type GrilleContent } from "./view";

const BASE: GrilleContent = {
    target: { sectors: ["Logiciel"], companySizes: ["50 à 250"], zones: ["Île-de-France"], functions: ["Directeur commercial"] },
    criteria: [
        { kind: "MANDATORY", label: "Décide de l'achat", guidance: "Il le dit lui-même" },
        { kind: "MANDATORY", label: "Besoin exprimé", guidance: null },
        { kind: "MANDATORY", label: "Projet dans les 6 mois", guidance: null },
        { kind: "WISHED", label: "Budget connu", guidance: null },
        { kind: "EXCLUSION", label: "Clients existants", guidance: null },
    ],
};

test("diff: the same content, whatever the case and spacing, is no change", () => {
    const same: GrilleContent = {
        target: { ...BASE.target, sectors: ["  logiciel "] },
        criteria: BASE.criteria.map((c) => ({ ...c, label: c.label.toUpperCase(), guidance: c.guidance ? ` ${c.guidance} ` : "" })),
    };
    const d = diffGrilles(BASE, same);
    assert.ok(isEmptyDiff(d), JSON.stringify(d));
    assert.deepEqual(describeDiff(d), []);
});

test("diff: target items added and removed, notes changed", () => {
    const next: GrilleContent = {
        ...BASE,
        target: { ...BASE.target, sectors: ["Industrie"], zones: ["Île-de-France", "Hauts-de-France"], notes: "Hors filiales" },
    };
    const d = diffGrilles(BASE, next);
    assert.deepEqual(d.target.sectors, { added: ["Industrie"], removed: ["Logiciel"] });
    assert.deepEqual(d.target.zones, { added: ["Hauts-de-France"], removed: [] });
    assert.equal(d.notesChanged, true);
    const text = describeDiff(d).map((l) => l.text);
    assert.deepEqual(text, [
        "Secteurs : ajout de « Industrie ».",
        "Secteurs : retrait de « Logiciel ».",
        "Zones : ajout de « Hauts-de-France ».",
        "Les précisions sur la cible ont changé.",
    ]);
});

test("diff: criteria added, removed, moved between kinds, new guidance, new order", () => {
    const next: GrilleContent = {
        ...BASE,
        criteria: [
            { kind: "MANDATORY", label: "Projet dans les 6 mois", guidance: null },
            { kind: "MANDATORY", label: "Décide de l'achat", guidance: "Il le confirme en fin d'appel" },
            { kind: "MANDATORY", label: "Budget connu", guidance: null },
            { kind: "MANDATORY", label: "Équipe de 5 commerciaux ou plus", guidance: null },
            { kind: "EXCLUSION", label: "Clients existants", guidance: null },
        ],
    };
    const d = diffGrilles(BASE, next);
    assert.deepEqual(d.added.map((c) => c.label), ["Équipe de 5 commerciaux ou plus"]);
    assert.deepEqual(d.removed.map((c) => c.label), ["Besoin exprimé"]);
    assert.deepEqual(d.moved, [{ label: "Budget connu", from: "WISHED", to: "MANDATORY" }]);
    assert.deepEqual(d.guidanceChanged.map((g) => [g.label, g.before, g.after]), [["Décide de l'achat", "Il le dit lui-même", "Il le confirme en fin d'appel"]]);
    assert.deepEqual(d.reordered, ["MANDATORY"]);
    const lines = describeDiff(d);
    assert.deepEqual(lines, [
        { tone: "added", text: "Critère obligatoire ajouté : « Équipe de 5 commerciaux ou plus »." },
        { tone: "removed", text: "Critère obligatoire retiré : « Besoin exprimé »." },
        { tone: "changed", text: "« Budget connu » passe de critère souhaité à critère obligatoire." },
        { tone: "changed", text: "« Décide de l'achat » : la façon de le vérifier a changé." },
        { tone: "changed", text: "L'ordre des critères obligatoires a changé." },
    ]);
});

test("diff: removing a criterion is not a new order for the ones kept", () => {
    const next: GrilleContent = { ...BASE, criteria: BASE.criteria.filter((c) => c.label !== "Besoin exprimé") };
    const d = diffGrilles(BASE, next);
    assert.deepEqual(d.reordered, []);
    assert.deepEqual(describeDiff(d).map((l) => l.tone), ["removed"]);
});

test("diff: against nothing accepted yet, everything is added", () => {
    const d = diffGrilles(null, BASE);
    assert.equal(d.added.length, BASE.criteria.length);
    assert.deepEqual(d.target.functions.added, ["Directeur commercial"]);
    assert.equal(d.removed.length, 0);
});

test("view: the stored target is read defensively and criteria come by kind then position", () => {
    assert.deepEqual(readTarget(null), { sectors: [], companySizes: [], zones: [], functions: [] });
    assert.deepEqual(readTarget({ sectors: ["A", 3, " "], notes: "  " }), { sectors: ["A"], companySizes: [], zones: [], functions: [] });
    const c = contentOf({
        target: {},
        criteria: [
            { kind: "EXCLUSION", label: "x", guidance: null, position: 0 },
            { kind: "MANDATORY", label: "b", guidance: null, position: 1 },
            { kind: "MANDATORY", label: "a", guidance: null, position: 0 },
        ],
    });
    assert.deepEqual(c.criteria.map((x) => x.label), ["a", "b", "x"]);
});
