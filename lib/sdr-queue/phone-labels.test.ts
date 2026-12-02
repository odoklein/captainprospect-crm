/**
 * Labels and order of the numbers of a fiche:
 *     npx tsx --test lib/sdr-queue/phone-labels.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { labelPhones, phoneKeyOf, standardHint, type PhoneOwner } from "./phone-labels";

const person = (id: string, first: string, last: string, phone: string | null, extra: string[] = []): PhoneOwner => ({
    id,
    firstName: first,
    lastName: last,
    phone,
    additionalPhones: extra,
});

test("phoneKeyOf compares numbers written differently", () => {
    assert.equal(phoneKeyOf("+33 6 61 18 25 44"), phoneKeyOf("06 61 18 25 44"));
    assert.equal(phoneKeyOf("0033661182544"), "661182544");
});

test("a mobile is dialled before the switchboard, and every line says whose it is", () => {
    const list = labelPhones({
        contact: person("c1", "Marie", "Durand", "04 84 35 05 06", ["06 11 22 33 44"]),
        company: { phone: "01 23 45 67 89", additionalPhones: ["07 98 76 54 32"] },
        siblings: [person("c2", "Paul", "Martin", "06 55 44 33 22")],
    });
    assert.deepEqual(
        list.map((p) => `${p.label}|${p.note}`),
        [
            "Mobile|Ce contact",
            "Fixe|Ce contact",
            "Mobile|Paul Martin",
            "Mobile|Société",
            "Standard|Société",
        ],
    );
});

test("a company-level number that is a colleague's mobile is attributed to the colleague", () => {
    const list = labelPhones({
        contact: person("c1", "Marie", "Durand", null),
        company: { phone: null, additionalPhones: ["+33 6 55 44 33 22"] },
        siblings: [person("c2", "Paul", "Martin", "06 55 44 33 22")],
    });
    assert.equal(list.length, 1, "no duplicate");
    assert.equal(list[0].note, "Paul Martin");
    assert.equal(list[0].ownerContactId, "c2");
});

test("seven mobiles for seven contacts: seven distinct names, in order", () => {
    const siblings = Array.from({ length: 7 }, (_, i) => person(`s${i}`, `Prénom${i}`, `Nom${i}`, `06 00 00 00 0${i}`));
    const list = labelPhones({ contact: null, company: { phone: "02 00 00 00 00" }, siblings });
    assert.equal(list.length, 8);
    assert.deepEqual(list.slice(0, 7).map((p) => p.ownerName), siblings.map((s) => `${s.firstName} ${s.lastName}`));
    assert.equal(list[7].label, "Standard");
});

test("a mobile written on the company is a mobile, not a switchboard", () => {
    const [phone] = labelPhones({ contact: null, company: { phone: "06 12 34 56 78" }, siblings: [] });
    assert.equal(phone.label, "Mobile");
    assert.equal(phone.owner, "company");
});

test("junk is ignored", () => {
    assert.deepEqual(labelPhones({ contact: person("c1", "A", "B", " "), company: { phone: "12" }, siblings: [] }), []);
});

test("the hint names the mobiles available behind a switchboard", () => {
    const list = labelPhones({
        contact: null,
        company: { phone: "01 23 45 67 89", additionalPhones: ["06 11 22 33 44", "07 11 22 33 44"] },
        siblings: [],
    });
    const standard = list.find((p) => p.label === "Standard");
    assert.equal(standardHint(standard, list), "2 mobiles à essayer si le standard met en attente");
    assert.equal(standardHint(list[0], list), null, "only for the switchboard");
});
