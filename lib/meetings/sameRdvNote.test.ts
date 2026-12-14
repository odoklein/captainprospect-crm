/**
 * Note of a RDV saved twice, no database:
 *     npx tsx --test lib/meetings/sameRdvNote.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeSameRdvNote } from "./sameRdvNote";

test("the SDR's note replaces the calendar trace", () => {
    assert.equal(mergeSameRdvNote("RDV planifié via calendrier", "Rendez vous pris sur agenda de M. Hichem"), "Rendez vous pris sur agenda de M. Hichem");
    assert.equal(mergeSameRdvNote("RDV planifié via calendrier (Hichem)", "Démo vendredi"), "Démo vendredi");
});

test("a calendar trace never overwrites the SDR's note", () => {
    assert.equal(mergeSameRdvNote("Démo vendredi", "RDV planifié via calendrier"), "Démo vendredi");
    assert.equal(mergeSameRdvNote("Démo vendredi", "Rendez-vous planifié"), "Démo vendredi");
});

test("two notes of the SDR are both kept, once", () => {
    assert.equal(mergeSameRdvNote("Rendez vous pris sur agenda", "Cyril Ragonet"), "Rendez vous pris sur agenda\nCyril Ragonet");
    assert.equal(mergeSameRdvNote("Démo vendredi", "Démo vendredi"), "Démo vendredi");
    assert.equal(mergeSameRdvNote("Démo", "Démo vendredi 11 h"), "Démo vendredi 11 h");
    assert.equal(mergeSameRdvNote("Démo vendredi 11 h", "Démo"), "Démo vendredi 11 h");
});

test("empty sides", () => {
    assert.equal(mergeSameRdvNote(null, null), null);
    assert.equal(mergeSameRdvNote(null, "Démo"), "Démo");
    assert.equal(mergeSameRdvNote("Démo", "  "), "Démo");
});
