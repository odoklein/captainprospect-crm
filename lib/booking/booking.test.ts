import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingLinksSchema, isEmbeddableBookingUrl, optionalBookingUrlSchema, parseBookingUrl, readBookingLinks, usableBookingLinks } from "./links";
import { clientCommercialUpdateSchema, toAgendaCommercial, withPrimaryValue } from "./commercial";

test("parseBookingUrl keeps web links and adds a missing https://", () => {
    assert.equal(parseBookingUrl(" https://calendly.com/jean/30min "), "https://calendly.com/jean/30min");
    assert.equal(parseBookingUrl("cal.com/jean"), "https://cal.com/jean");
});

test("parseBookingUrl refuses what cannot be opened as a web page", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "mailto:a@b.fr", "calendly", "voir avec jean", "https://user:pw@x.fr", ""]) {
        assert.equal(parseBookingUrl(bad), null, bad);
    }
});

test("links saved as url or value are both read", () => {
    assert.deepEqual(readBookingLinks([{ value: "https://cal.com/a" }, { label: "Démo", url: "https://cal.com/b", durationMinutes: 45 }, {}, null]), [
        { label: "", url: "https://cal.com/a", durationMinutes: 30 },
        { label: "Démo", url: "https://cal.com/b", durationMinutes: 45 },
    ]);
});

test("an unusable link stays readable for editing but is not offered for booking", () => {
    const saved = [{ label: "x", url: "javascript:alert(1)", durationMinutes: 30 }];
    assert.equal(readBookingLinks(saved).length, 1);
    assert.equal(usableBookingLinks(saved).length, 0);
});

test("schemas normalise and refuse", () => {
    assert.equal(optionalBookingUrlSchema.parse("  "), "");
    assert.equal(optionalBookingUrlSchema.safeParse("javascript:alert(1)").success, false);
    assert.deepEqual(bookingLinksSchema.parse([{ label: " ", url: "cal.com/a", durationMinutes: 30 }]), [
        { label: "Rendez-vous", url: "https://cal.com/a", durationMinutes: 30 },
    ]);
});

test("Microsoft Bookings links are not embeddable", () => {
    assert.equal(isEmbeddableBookingUrl("https://outlook.office365.com/book/x"), false);
    assert.equal(isEmbeddableBookingUrl("https://calendly.com/a"), true);
});

test("withPrimaryValue changes only the primary entry", () => {
    const entries = [
        { value: "a@x.fr", label: "Perso", isPrimary: false },
        { value: "b@x.fr", label: "Pro", isPrimary: true },
    ];
    assert.deepEqual(withPrimaryValue(entries, "c@x.fr").map((e) => e.value), ["a@x.fr", "c@x.fr"]);
    assert.deepEqual(withPrimaryValue(entries, ""), [{ value: "a@x.fr", label: "Perso", isPrimary: true }]);
    assert.deepEqual(withPrimaryValue([], "d@x.fr"), [{ value: "d@x.fr", label: "Pro", isPrimary: true }]);
});

test("a client never gets internal fields and cannot set them", () => {
    const row = {
        id: "1", firstName: "A", lastName: "B", title: null, department: "d", territory: "t", notes: "secret",
        emails: [], phones: [], bookingLinks: [], isActive: true, portalUser: { email: "a@x.fr", isActive: true },
    };
    const seen = toAgendaCommercial(row, "CLIENT");
    for (const key of ["notes", "territory", "department", "portal"]) assert.equal(key in seen, false, key);
    assert.equal(toAgendaCommercial(row, "MANAGER").notes, "secret");
    assert.deepEqual(clientCommercialUpdateSchema.parse({ title: "DG", isActive: false, notes: "x" }), { title: "DG" });
});
