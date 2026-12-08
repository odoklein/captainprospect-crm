/**
 * The import's pure half: reading files, recognising columns, turning lines
 * into prospects. Header sets are the real ones of past imports.
 *     npm run test:import
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

import { decodeBytes, parseDelimited, readDelimitedTable, readWorkbook, toCsvChunks, toTable } from "./table";
import { detectColumns, detectHistory, guessResult, headerOverlap, setColumnTarget } from "./columns";
import { parseFileDate, personKeys, readActions, readRow, splitFullName, tidyPhone } from "./rows";
import { companiesKept, planImport, reachOf, sameCompany } from "./plan";

const utf8 = (s: string) => new TextEncoder().encode(s);
const tableOf = (csv: string) => readDelimitedTable(utf8(csv));
const planOf = (csv: string) => {
    const t = tableOf(csv);
    return planImport(t, detectColumns(t.headers, t.rows));
};

test("file: accents survive whatever Excel saved", () => {
    const text = "Société;Téléphone\nBéranger;0102030405";
    const latin = Uint8Array.from(text, (c) => c.charCodeAt(0));
    assert.deepEqual(readDelimitedTable(latin).rows, [["Béranger", "0102030405"]]);
    assert.equal(decodeBytes(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8("Société")])), "Société");
    const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from("é;ù", (c) => c.charCodeAt(0)).buffer)]);
    assert.equal(decodeBytes(utf16), "é;ù");
});

test("file: a line break inside a quoted cell is not a new prospect", () => {
    const t = tableOf('Société,Note,Téléphone\nAcme,"Standard fermé\nDemander Paul",0102030405\nBeta,,0203040506');
    assert.equal(t.rows.length, 2);
    assert.equal(t.rows[0][1], "Standard fermé\nDemander Paul");
});

test("file: an unclosed quote does not swallow the lines after it", () => {
    assert.equal(parseDelimited('a;b\n"Acme;1\nBeta;2\nGamma;3', ";").length, 4);
});

test("file: the delimiter is the one that makes columns, commas in the text included", () => {
    const t = tableOf("Société;Activité;Ville\nAcme;Conseil, formation, audit;Lyon\nBeta;Vente, location;Paris");
    assert.deepEqual(t.headers, ["Société", "Activité", "Ville"]);
});

test("file: title lines, blank lines, padding columns and repeated titles", () => {
    const t = toTable([["Export du 12/11", "", ""], ["", "", ""], ["Société", "Téléphone", "Téléphone", ""], ["Acme", "01", "02", ""]]);
    assert.deepEqual(t.headers, ["Société", "Téléphone", "Téléphone (2)"]);
    assert.deepEqual(t.rows, [["Acme", "01", "02"]]);
    assert.deepEqual(t.lines, [4]);
});

test("file: no header line, the first prospect is kept", () => {
    const t = tableOf("Acme;0102030405;a@acme.fr\nBeta;0203040506;b@beta.fr");
    assert.equal(t.headerless, true);
    assert.equal(t.rows.length, 2);
    const targets = detectColumns(t.headers, t.rows).map((m) => m.targetField);
    assert.deepEqual(targets, ["", "company.phone", "contact.email"]);
});

test("file: Excel workbook, numbers and dates as people read them", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Vide");
    const ws = wb.addWorksheet("Base");
    ws.addRow(["Société", "Téléphone", "Date", "Site"]);
    ws.addRow(["Acme", 612345678, new Date(Date.UTC(2026, 10, 3)), { text: "acme.fr", hyperlink: "https://acme.fr" }]);
    const sheets = await readWorkbook(new Uint8Array(await wb.xlsx.writeBuffer()));
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].name, "Base");
    assert.deepEqual(sheets[0].table.rows, [["Acme", "612345678", "03/11/2026", "acme.fr"]]);
});

test("file: chunks keep every line and quoted breaks", () => {
    const rows = Array.from({ length: 50 }, (_, i) => [`Société ${i}`, 'a "b"\nc']);
    const chunks = toCsvChunks(["Société", "Note"], rows, 400);
    assert.ok(chunks.length > 3);
    assert.equal(chunks.reduce((n, c) => n + c.rows, 0), 50);
    assert.deepEqual(chunks.flatMap((c) => tableOf(c.csv).rows), rows);
});

// Headers of the 8 imports saved in the CRM (the two longest shortened), with the field each column should get.
// Mostly what the manager chose; numbers the old screen forced them to drop are kept here.
const REAL: Record<string, string> = {
    "Google Maps": "name=>company.name|category=>company.industry|phone=>company.phone|email=>contact.email|website=>company.website|address=>company.Adresse|city=>company.Ville|postal_code=>|state=>|country=>company.country|rating=>|reviews_count=>|social_links=>|google_maps_url=>|source_query=>|created_at=>",
    "Apify Maps": "title=>company.name|categoryName=>company.industry|address=>company.Adresse|city=>company.Ville|countryCode=>company.country|phone=>company.phone|website=>company.website|totalScore=>|reviewsScrapedCount=>|insideSearchArea=>|location/lat=>|location/lng=>|placeId=>|url=>",
    "Cognism enrich": "Cognism ID=>|First Name=>contact.firstName|Last Name=>contact.lastName|Matched Status=>|sId=>|List Name=>|Job Title Input=>contact.title|Company Name Input=>company.name|Country Input=>company.country|Linkedin Input=>contact.linkedin|Location Status=>|Seniority=>|Mobile=>contact.phone|Direct=>contact.additionalPhones|Office=>company.phone|HQ=>company.additionalPhones|Headcount=>company.size|Industries=>company.industry|SIC=>|Revenue=>|Cognism Email=>contact.email|Cognism Email Verified=>|Lead Source=>|Optimistic Match=>|Matched Website=>company.website|Company Type=>|Company Tech=>",
    "Fichier client": "Compte=>company.name|Contact=>contact.fullName|Fonction=>contact.title|Ligne directe=>contact.additionalPhones|Mobile=>contact.phone|Standard=>company.phone",
    "Cognism export": "Name=>|First Name=>contact.firstName|Last Name=>contact.lastName|Job Title=>contact.title|Seniority=>|Company=>company.name|Industry=>company.industry|Company Type=>|Country=>company.country|Email=>contact.email|Email Domain=>|Email Status=>|Email Quality=>|Email Score=>|Email Verified=>|Has Mobile=>|Has Direct Dial=>|Mobile Score=>|Do Not Call=>|Skip Reason=>|LinkedIn URL=>contact.linkedin|Company LinkedIn=>|Company Phone=>company.phone|Founded=>|Timezone=>",
    "Sourcing": "Société=>company.name|Activité=>company.industry|NAF=>|Téléphone=>company.phone|Type de ligne=>|Site web=>company.website|Code postal=>|SIREN=>|Note=>|Avis=>|Dirigeant=>contact.fullName|Fonction=>contact.title|Sources=>|Déjà au CRM=>|Fiche Maps=>",
    "Clay A": "tier=>|fit=>|priority_score=>|company=>company.name|first_name=>contact.firstName|last_name=>contact.lastName|job_title=>contact.title|email=>contact.email|email_type=>|phone=>contact.phone|linkedin=>contact.linkedin|website=>company.website|industry=>company.industry|country=>company.country|this_person_replied=>|best_reply=>|reply_date=>|window=>",
    "Clay B": "segment=>|first_name=>contact.firstName|last_name=>contact.lastName|job_title=>contact.title|email=>contact.email|email_status=>|linkedin=>contact.linkedin|company=>company.name|website=>company.website|industry=>company.industry|employees=>company.size|city_region=>|company_linkedin=>|company_phone=>company.phone|company_phone_source=>|company_phone_confidence=>",
};

for (const [name, spec] of Object.entries(REAL)) {
    test(`columns: ${name} is recognised without a correction`, () => {
        const pairs = spec.split("|").map((p) => p.split("=>") as [string, string]);
        const got = detectColumns(pairs.map(([h]) => h));
        const wrong = got.filter((m, i) => m.targetField !== pairs[i][1]).map((m) => `${m.csvColumn}: ${m.targetField || "∅"}`);
        assert.deepEqual(wrong, []);
    });
}

test("columns: « Nom » depends on its neighbours", () => {
    const t = (...h: string[]) => detectColumns(h).map((m) => m.targetField);
    assert.deepEqual(t("Nom", "Prénom", "Société"), ["contact.lastName", "contact.firstName", "company.name"]);
    assert.deepEqual(t("Nom", "Société"), ["contact.fullName", "company.name"]);
    assert.deepEqual(t("Nom", "Téléphone"), ["company.name", "company.phone"]);
});

test("columns: six phone columns are six numbers, the mobile first", () => {
    const got = detectColumns(["Company", "First Name", "Phone 1", "Phone 2", "Mobile Phone", "Office Phone", "HQ Phone"]);
    assert.deepEqual(got.map((m) => m.targetField), [
        "company.name", "contact.firstName", "contact.additionalPhones", "contact.additionalPhones", "contact.phone", "company.phone", "company.additionalPhones",
    ]);
});

test("columns: the values overrule a misleading title", () => {
    const got = detectColumns(["Société", "Email", "Info"], [["Acme", "valid", "a@acme.fr"], ["Beta", "catch-all", "b@beta.fr"]]);
    assert.deepEqual(got.map((m) => m.targetField), ["company.name", "", "contact.email"]);
});

test("columns: choosing a field frees the column that had it, phones excepted", () => {
    const base = [{ csvColumn: "A", targetField: "contact.email" }, { csvColumn: "B", targetField: "" }];
    assert.deepEqual(setColumnTarget(base, "B", "contact.email").map((m) => m.targetField), ["", "contact.email"]);
    const phones = [{ csvColumn: "A", targetField: "contact.phone" }, { csvColumn: "B", targetField: "" }];
    assert.deepEqual(setColumnTarget(phones, "B", "contact.phone").map((m) => m.targetField), ["contact.phone", "contact.phone"]);
});

test("line: a number without a name goes to the company, never to the bin", () => {
    const plan = planOf("Entreprise;Téléphone;Ville\nAcme;0102030405;Lyon\nBeta;0203040506;Paris\nGamma;;Lille");
    assert.deepEqual(reachOf(plan.companies), { companies: 3, prospects: 3, callable: 2, emailOnly: 0, unreachable: 1 });
    const row = readRow({ S: "Acme", T: "0102030405", M: "0611111111" }, [
        { csvColumn: "S", targetField: "company.name" }, { csvColumn: "T", targetField: "contact.phone" }, { csvColumn: "M", targetField: "contact.additionalPhones" },
    ])!;
    assert.equal(row.contact, null);
    assert.equal(row.company.phone, "0102030405");
    assert.deepEqual(row.companyPhones, ["0611111111"]);
});

test("line: an empty main number takes the next one", () => {
    const row = readRow({ S: "Acme", P: "Jean", M: "", D: "0102030405 / 0611111111" }, [
        { csvColumn: "S", targetField: "company.name" }, { csvColumn: "P", targetField: "contact.firstName" },
        { csvColumn: "M", targetField: "contact.phone" }, { csvColumn: "D", targetField: "contact.additionalPhones" },
    ])!;
    assert.equal(row.contact!.phone, "0102030405");
    assert.deepEqual(row.contact!.additionalPhones, ["0611111111"]);
});

test("phone: what Excel ate is put back, only for French files", () => {
    assert.deepEqual(tidyPhone("612345678"), { phone: "0612345678", repaired: true });
    assert.deepEqual(tidyPhone("33612345678"), { phone: "+33612345678", repaired: true });
    assert.deepEqual(tidyPhone("612345678", "Spain"), { phone: "612345678", repaired: false });
    assert.deepEqual(tidyPhone("06 12 34 56 78"), { phone: "06 12 34 56 78", repaired: false });
    assert.deepEqual(tidyPhone("4 72 10 20 30"), { phone: "04 72 10 20 30", repaired: true });
    assert.equal(tidyPhone("n/a"), null);
    assert.equal(tidyPhone("3,36E+10"), null);
});

test("person: full names in every order", () => {
    assert.deepEqual(splitFullName("Mme Claire DUPONT"), { firstName: "Claire", lastName: "DUPONT" });
    assert.deepEqual(splitFullName("DUPONT MARTIN Claire"), { firstName: "Claire", lastName: "DUPONT MARTIN" });
    assert.deepEqual(splitFullName("Dupont, Claire"), { firstName: "Claire", lastName: "Dupont" });
    assert.deepEqual(splitFullName("Jean-Pierre de La Tour"), { firstName: "Jean-Pierre", lastName: "de La Tour" });
});

test("person: two unnamed directors with two numbers are two people", () => {
    assert.notDeepEqual(personKeys({ title: "Directeur", phone: "0102030405" }), personKeys({ title: "Directeur", phone: "0203040506" }));
    const plan = planOf("Société;Prénom;Nom;Email;Téléphone\nAcme;Léa;Roy;lea@acme.fr;\nACME ;Léa;Roy;lea@acme.fr;0102030405");
    assert.equal(plan.companies.length, 1);
    assert.equal(plan.companies[0].people.length, 1);
    assert.equal(plan.companies[0].people[0].phone, "0102030405", "the second line completes the first");
    assert.equal(plan.mergedLines, 1);
});

test("plan: lines without a company are listed with their place in the file", () => {
    const plan = planOf("Société;Téléphone\nAcme;0102030405\n;0203040506\nBeta;0304050607");
    assert.deepEqual(plan.rejected.map((r) => r.line), [3]);
});

test("plan: each duplicates choice counts what really enters the list", () => {
    const plan = planOf("Société;Téléphone\nNeuve;0102030405\nConnue;0203040506\nAppelée;0304050607\nRDV;0405060708");
    const known = {
        existing: new Map([
            ["connue", { listName: "A", sameList: false, worked: false }],
            ["appelée", { listName: "A", sameList: false, worked: true }],
        ]),
        booked: new Set(["rdv"]),
    };
    const names = (c: "skip" | "smart_merge", w: boolean) => companiesKept(plan, known, c, w).map((x) => x.name);
    assert.deepEqual(names("skip", false), ["Neuve"]);
    assert.deepEqual(names("smart_merge", true), ["Neuve", "Connue"]);
    assert.deepEqual(names("smart_merge", false), ["Neuve", "Connue", "Appelée"]);
});

test("plan: a near name needs the same site or number to be the same company", () => {
    assert.equal(sameCompany({ website: "https://www.beranger.fr/contact" }, { website: "beranger.fr" }), true);
    assert.equal(sameCompany({ phone: "+33 1 02 03 04 05" }, { phone: "0102030405" }), true);
    assert.equal(sameCompany({ phone: "0102030405" }, { phone: "0203040506" }), false);
    assert.equal(sameCompany({}, {}), false);
});

test("history: each call keeps its own date, and one note stays one note", () => {
    const groups = [{ statusColumn: "S1", dateColumn: "D1" }, { statusColumn: "S2", dateColumn: "D2" }];
    const two = readActions({ S1: "Absent", D1: "", S2: "Rappel", D2: "02/11/2026" }, null, groups);
    assert.deepEqual(two.map((a) => a.date), ["", "02/11/2026"]);
    const one = readActions({ S: "Rappel", N: "Voir Paul ; pas avant lundi" }, { statusColumn: "S", noteColumn: "N" });
    assert.equal(one[0].note, "Voir Paul ; pas avant lundi");
    const multi = readActions({ S: "Absent ; Rappel", D: "01/11/2026;02/11/2026" }, { statusColumn: "S", dateColumn: "D" });
    assert.deepEqual(multi.map((a) => a.date), ["01/11/2026", "02/11/2026"]);
});

test("history: recognised columns, statuses that exist in the CRM", () => {
    const headers = ["Société", "Statut", "Date d'appel", "Commentaires"];
    const rows = [["Acme", "NRP", "02/11/2026", "x"], ["Beta", "RDV pris", "03/11/2026", ""]];
    assert.deepEqual(detectHistory(headers, rows, detectColumns(headers, rows)), {
        statusColumn: "Statut", dateColumn: "Date d'appel", callbackDateColumn: "", noteColumn: "Commentaires", channelColumn: "",
    });
    assert.equal(guessResult("Ne répond pas"), "NO_RESPONSE");
    assert.equal(guessResult("Pas intéressé"), "REFUS");
    assert.equal(guessResult("RDV annulé"), "MEETING_CANCELLED");
    assert.equal(guessResult("Mail envoyé"), "MAIL_ENVOYE");
    assert.equal(guessResult("???"), "");
});

test("dates and known files", () => {
    assert.equal(parseFileDate("03/11/2026 14:30")?.getHours(), 14);
    assert.equal(parseFileDate("31/02/2026"), undefined);
    assert.equal(headerOverlap(["Company Name", "phone"], ["company_name", "Phone"]), 1);
});
