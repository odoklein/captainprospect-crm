/**
 * Sourcing AI layer: what is kept from a model answer.
 *     npx tsx --test lib/sourcing/intel.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    applyContacts,
    bandsFor,
    freeSignals,
    freshLeads,
    headcountLabel,
    leadKeys,
    locationChip,
    normalizeBrief,
    normalizeCell,
    normalizeFit,
    siteContacts,
    webSignalsFrom,
} from "./intel";
import type { SourcedLead } from "./types";

const lead = (extra: Partial<SourcedLead> = {}): SourcedLead => ({ id: "gmaps:1", sources: ["gmaps"], name: "Cabinet Morel", contacts: [], ...extra });

test("« de 10 à 50 salariés » is the 10-19 and 20-49 bands", () => {
    assert.deepEqual(bandsFor(10, 50), ["11", "12"]);
    assert.deepEqual(bandsFor(null, 9), ["01", "02", "03"]);
    assert.deepEqual(bandsFor(250, null), ["32", "41", "42", "51"]);
    assert.equal(bandsFor(null, null), undefined);
    assert.equal(bandsFor(60, 10), undefined);
    assert.equal(headcountLabel(["11", "12"]), "10 à 49 salariés");
});

test("locations become the picker's chips, unknown places are dropped", () => {
    assert.equal(locationChip({ kind: "region", name: "auvergne-rhone-alpes" }), "Auvergne-Rhône-Alpes (région)");
    assert.equal(locationChip({ kind: "departement", code: "33" }), "Gironde (33)");
    assert.equal(locationChip({ kind: "ville", name: "lyon", code: "69" }), "Lyon (69)");
    assert.equal(locationChip({ kind: "pays", name: "France" }), "France (pays)");
    assert.equal(locationChip({ kind: "region", name: "Atlantide" }), null);
});

test("a brief keeps valid activities, NAF codes and known signals only", () => {
    const b = normalizeBrief({
        activities: [{ label: "expert-comptable", naf: "69.20z" }, { label: "Expert-comptable" }, { naf: "bad" }],
        locations: [{ kind: "region", name: "Bretagne" }, { kind: "region", name: "Bretagne" }],
        employeesMin: 10,
        employeesMax: 50,
        signals: ["hiring", "astrology"],
        excludeKnown: true,
        depth: "deep",
        notes: ["CA > 2 M€"],
    });
    assert.deepEqual(b.query.activities, [{ label: "Expert-comptable", naf: "69.20Z" }]);
    assert.deepEqual(b.query.locations, ["Bretagne (région)"]);
    assert.deepEqual(b.query.headcount, ["11", "12"]);
    assert.deepEqual(b.signals, ["hiring"]);
    assert.equal(b.excludeKnown, true);
    assert.equal(b.query.depth, "deep");
    assert.deepEqual(b.notes, ["CA > 2 M€"]);
    assert.deepEqual(normalizeBrief(null).query, {});
});

test("fit is clamped and graded", () => {
    assert.deepEqual(normalizeFit({ score: 94, reasons: ["Dans la zone", "", 3] }), { grade: "A", score: 94, reasons: ["Dans la zone"] });
    assert.equal(normalizeFit({ score: 140 })?.score, 100);
    assert.equal(normalizeFit({ score: 60 })?.grade, "B");
    assert.equal(normalizeFit({ score: "x" }), null);
});

test("a web answer without a page is « non trouvé »", () => {
    const col = { kind: "yesno" as const, where: "web" as const };
    assert.equal(normalizeCell({ answer: "Oui" }, col).value, null);
    const c = normalizeCell({ answer: "Oui, 3 gestionnaires paie", url: "https://cabinet.fr/equipe" }, col);
    assert.equal(c.value, "Oui, 3 gestionnaires paie");
    assert.equal(c.source?.url, "https://cabinet.fr/equipe");
    assert.equal(normalizeCell({ answer: "Je ne sais pas", url: "https://x.fr" }, col).value, null);
    assert.equal(normalizeCell({ answer: "peut-être", url: "https://x.fr" }, col).value, null);
});

test("numbers, choices and known answers", () => {
    assert.equal(normalizeCell({ answer: "environ 12 agences", url: "https://x.fr" }, { kind: "number", where: "web" }).value, "12");
    const choice = { kind: "choice" as const, choices: ["Professionnels", "Particuliers", "Les deux"], where: "web" as const };
    assert.equal(normalizeCell({ answer: "particuliers", url: "https://x.fr" }, choice).value, "Particuliers");
    assert.equal(normalizeCell({ answer: "Associations", url: "https://x.fr" }, choice).value, null);
    assert.equal(normalizeCell({ answer: "Le gérant" }, { kind: "text", where: "known" }).value, "Le gérant");
});

test("site contacts: seen emails are « trouvé », pattern emails stay on the company's domain", () => {
    const { contacts, companyEmail } = siteContacts(
        {
            contacts: [
                { firstName: "Claire", lastName: "Morel", title: "Associée", email: "C.Morel@cabinet-morel.fr", emailSeen: true, url: "https://cabinet-morel.fr/equipe" },
                { firstName: "Paul", lastName: "Morel", email: "p.morel@cabinet-morel.fr", emailSeen: false },
                { firstName: "Inès", lastName: "Garnier", email: "ines@gmail.com", emailSeen: false },
                { firstName: "", lastName: "", email: "contact@cabinet-morel.fr", emailSeen: true },
                { firstName: "Claire", lastName: "Morel" },
            ],
        },
        { website: "cabinet-morel.fr" },
    );
    assert.equal(contacts.length, 3);
    assert.equal(contacts[0].email, "c.morel@cabinet-morel.fr");
    assert.equal(contacts[0].emailStatus, "found");
    assert.equal(contacts[1].emailStatus, "probable");
    assert.equal(contacts[2].email, undefined);
    assert.equal(companyEmail, "contact@cabinet-morel.fr");
});

test("waterfall adds people and fills a missing email, never replaces a phone", () => {
    const base = lead({ phone: "+33455501234", contacts: [{ firstName: "Claire", lastName: "Morel", title: "Gérante", source: "annuaire" }] });
    const out = applyContacts(base, {
        contacts: [{ firstName: "Claire", lastName: "Morel", email: "c@x.fr", emailStatus: "found", source: "site" }, { firstName: "Paul", lastName: "Roux", source: "site" }],
        phone: "+33100000000",
        phoneSource: "lookup",
    });
    assert.equal(out.phone, "+33455501234");
    assert.equal(out.contacts.length, 2);
    assert.equal(out.contacts[0].email, "c@x.fr");
    assert.equal(out.contacts[0].title, "Gérante");
});

test("free signals from the registry and Maps", () => {
    const s = freeSignals(lead({ founded: "2025-06-01", sites: 3, rating: 4.7, reviews: 86 }), new Date("2026-12-15T00:00:00Z"));
    assert.deepEqual(s.map((x) => x.id), ["young", "multiSite", "wellRated"]);
    assert.equal(freeSignals(lead({ founded: "2020-01-01", rating: 4.9, reviews: 3 }), new Date("2026-12-15T00:00:00Z")).length, 0);
});

test("web signals need a page", () => {
    const s = webSignalsFrom({ hiring: { yes: true, jobs: ["Comptable", "Assistant paie"], url: "https://wttj.fr/x" }, news: { text: "Ouvre une agence", url: "nope" } });
    assert.equal(s.length, 1);
    assert.equal(s[0].label, "Recrute 2 postes");
});

test("a veille spots only companies it never saw", () => {
    const seen = lead({ siren: "123456789", website: "a.fr" });
    const known = new Set(leadKeys(seen));
    const again = lead({ id: "annuaire:123456789", siren: "123456789" });
    const sameSite = lead({ id: "gmaps:2", name: "Autre nom", website: "www.a.fr" });
    const fresh = lead({ id: "gmaps:3", name: "Nouveau cabinet", postalCode: "69003" });
    assert.deepEqual(freshLeads(known, [again, sameSite, fresh]).map((l) => l.id), ["gmaps:3"]);
});
