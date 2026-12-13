/**
 * The small model's answers, and what the import accepts of them. The model
 * itself is not called here: these are the checks between its answer and the screen.
 *     npm run test:import
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { detectColumns } from "./columns";
import type { ColumnMapping } from "./rows";
import { applySmartPick, briefColumns, countChanges, maskValue, mergeSmartColumns, readSmartHistory, readSmartPick, readSmartResults } from "./smart";

const ruled = (headers: string[], targets: string[]): ColumnMapping[] => headers.map((csvColumn, i) => ({ csvColumn, targetField: targets[i] ?? "" }));
const merged = (headers: string[], rows: string[][], targets: string[], columns: Record<string, unknown>) =>
    mergeSmartColumns(headers, rows, ruled(headers, targets), { columns }).map((m) => m.targetField);

test("brief: the shape leaves, not the person", () => {
    assert.equal(maskValue("claire.dupont@beranger.fr"), "…@beranger.fr");
    assert.equal(maskValue("+33 6 12 34 56 78"), "+33 6 1x xx xx xx");
    assert.equal(maskValue("0612345678"), "0612xxxxxx");
    assert.equal(maskValue("03/11/2026"), "03/11/2026");
    assert.equal(maskValue("Directrice  des achats"), "Directrice des achats");
    const [email, empty] = briefColumns(["Email", "Vide"], [["a@x.fr", ""], ["b@x.fr", ""], ["", ""]]);
    assert.deepEqual(email, { h: "Email", v: ["…@x.fr"], n: 2, d: 2 });
    assert.deepEqual(empty, { h: "Vide", v: [], n: 0, d: 0 });
});

test("columns: the model corrects the rules where the values agree", () => {
    const headers = ["Client", "Société cible", "Tel"];
    const rows = [["Suzali", "Acme", "0102030405"], ["Suzali", "Beta", "0203040506"], ["Suzali", "Gamma", "0304050607"]];
    // « Client » says the same name on every line: the prospects are in the next column.
    assert.deepEqual(merged(headers, rows, ["company.name", "", "company.phone"], { 0: "skip", 1: "company.name", 2: "company.phone" }), ["", "company.name", "company.phone"]);
    // The other way round: the model may not move the name onto a column that never changes.
    assert.deepEqual(merged(headers, rows, ["", "company.name", "company.phone"], { 0: "company.name", 1: "skip", 2: "company.phone" }), ["", "company.name", "company.phone"]);
    assert.equal(countChanges(ruled(headers, ["company.name", "", ""]), ruled(headers, ["", "company.name", ""])), 2);
});

test("columns: an answer the values contradict is refused", () => {
    assert.deepEqual(merged(["Email status"], [["valid"], ["invalid"]], [""], { 0: "contact.email" }), [""]);
    assert.deepEqual(merged(["Date"], [["03/11/2026"], ["04/11/2026"]], [""], { 0: "contact.phone" }), [""]);
    assert.deepEqual(merged(["Lien"], [["https://www.linkedin.com/in/x"], ["https://www.linkedin.com/in/y"]], [""], { 0: "company.website" }), [""]);
    assert.deepEqual(merged(["Site"], [["beranger.de"], ["https://acme.io/contact"]], [""], { 0: "company.website" }), ["company.website"]);
    assert.deepEqual(merged(["Contact"], [["a@x.fr"], ["b@x.fr"]], [""], { 0: "contact.fullName" }), [""]);
    // A field that does not exist, no answer, an empty column: the rules stand.
    assert.deepEqual(merged(["CA"], [["1 M€"]], ["company.CA"], { 0: "company.revenue" }), ["company.CA"]);
    assert.deepEqual(merged(["CA"], [["1 M€"]], ["company.CA"], {}), ["company.CA"]);
    assert.deepEqual(merged(["Email"], [[""], [""]], ["contact.email"], { 0: "skip" }), ["contact.email"]);
});

test("columns: no number is lost, and each side has one main number", () => {
    const rows = [["0612345678", "0102030405"], ["0698765432", "0203040506"]];
    assert.deepEqual(merged(["Mobile", "Fixe"], rows, ["contact.phone", "company.phone"], { 0: "skip", 1: "skip" }), ["contact.phone", "company.phone"]);
    assert.deepEqual(merged(["Mobile", "Ligne directe"], rows, ["contact.phone", "contact.additionalPhones"], { 0: "contact.phone", 1: "contact.phone" }), ["contact.phone", "contact.additionalPhones"]);
    assert.deepEqual(merged(["Tel 1", "Tel 2"], rows, ["", ""], { 0: "company.additionalPhones", 1: "company.additionalPhones" }), ["company.phone", "company.additionalPhones"]);
});

test("columns: one column per single field, free fields under a clean name", () => {
    const rows = [["a@x.fr", "pro-a@x.fr"], ["", "pro-b@x.fr"], ["", "pro-c@x.fr"]];
    assert.deepEqual(merged(["Email", "Work Email"], rows, ["contact.email", ""], { 0: "contact.email", 1: "contact.email" }), ["", "contact.email"]);
    assert.deepEqual(merged(["city"], [["Lyon"], ["Paris"]], [""], { 0: "custom:company:ville" }), ["company.Ville"]);
    // A free field never lands on a real one, and a dot cannot break its address.
    assert.deepEqual(merged(["x"], [["Lyon"]], [""], { 0: "custom:company:name" }), ["company.Name"]);
    assert.deepEqual(merged(["Chiffre d'affaires"], [["1 M€"]], [""], { 0: "custom:company:C.A. 2025" }), ["company.C A 2025"]);
    assert.deepEqual(merged(["Code postal"], [["69001"]], [""], { 0: "custom:company:" }), ["company.Code postal"]);
    // A column of past calls is not a prospect field.
    assert.deepEqual(merged(["Statut"], [["NRP"]], ["company.Statut"], { 0: "history" }), [""]);
});

test("columns: a real file, rules first then the model", () => {
    const headers = ["Enseigne", "Interlocuteur", "Mob.", "Courriel pro", "Dpt"];
    const rows = [
        ["Boulangerie Martin", "Paul Martin", "0612345678", "paul@martin.fr", "69"],
        ["Garage Leroy", "Anne Leroy", "0698765432", "anne@leroy.fr", "38"],
    ];
    const rules = detectColumns(headers, rows);
    const next = mergeSmartColumns(headers, rows, rules, {
        columns: { 0: "company.name", 1: "contact.fullName", 2: "contact.phone", 3: "contact.email", 4: "custom:company:Département" },
    });
    assert.deepEqual(next.map((m) => m.targetField), ["company.name", "contact.fullName", "contact.phone", "contact.email", "company.Département"]);
});

test("history: the model's columns, checked against the file", () => {
    const headers = ["Société", "Suivi", "Date suivi"];
    const rows = [["Acme", "NRP", "02/11/2026"], ["Beta", "Rappel", "03/11/2026"]];
    const mappings = ruled(headers, ["company.name", "", ""]);
    assert.deepEqual(readSmartHistory(headers, rows, mappings, { columns: {}, history: { status: 1, date: 2, callback: 1, note: null, channel: 99 } }), {
        statusColumn: "Suivi", dateColumn: "Date suivi", callbackDateColumn: "", noteColumn: "", channelColumn: "",
    });
    // A column already used for the prospect, or no status at all: no history.
    assert.equal(readSmartHistory(headers, rows, mappings, { columns: {}, history: { status: 0 } }), null);
    assert.equal(readSmartHistory(headers, rows, mappings, { columns: {}, history: { status: null } }), null);
    assert.equal(readSmartHistory(headers, rows, mappings, { columns: {} }), null);
});

test("results: only results that exist, and doubt stays a question", () => {
    const allowed = new Set(["NO_RESPONSE", "REFUS"]);
    assert.deepEqual(readSmartResults(["Tombé sur messagerie", " KO ", "Vu", "Nouveau"], { 0: "NO_RESPONSE", 1: "?", 2: "SOLD", 3: "none" }, allowed), {
        "tombé sur messagerie": "NO_RESPONSE",
        nouveau: "none",
    });
    assert.deepEqual(readSmartResults(["x"], null, allowed), {});
});

test("meetings: the model's picks, under what the person chose", () => {
    const headers = ["Créé le", "Date RDV", "Nom campagne", "Raison sociale", "Mail"];
    const picked = readSmartPick("rdv-manager", headers, { dateColumn: 1, companyNameColumn: 3, contactEmailColumn: 4, noteColumn: null, statusColumn: 0, meetingTypeColumn: 12 });
    // « statusColumn » is not a field of the manager's window, and column 12 does not exist.
    assert.deepEqual(picked, { dateColumn: "Date RDV", contactEmailColumn: "Mail", companyNameColumn: "Raison sociale" });

    const first = { dateColumn: "Créé le", companyNameColumn: "Nom campagne", noteColumn: "Créé le" };
    assert.deepEqual(applySmartPick("rdv-manager", first, picked, new Set()), { dateColumn: "Date RDV", contactEmailColumn: "Mail", companyNameColumn: "Raison sociale" });
    // A field set by hand stays, the date is never emptied, the prospect can still be found.
    assert.deepEqual(applySmartPick("rdv-manager", first, picked, new Set(["companyNameColumn"])).companyNameColumn, "Nom campagne");
    assert.deepEqual(applySmartPick("rdv-manager", first, {}, new Set()), { dateColumn: "Créé le", companyNameColumn: "Nom campagne" });
});

test("blacklist: its three fields, and nothing from another window", () => {
    const headers = ["Compte", "Domaine", "Standard", "Motif"];
    assert.deepEqual(readSmartPick("exclusions", headers, { companyName: 0, website: 1, phone: 2, dateColumn: 3 }), { companyName: "Compte", website: "Domaine", phone: "Standard" });
});
