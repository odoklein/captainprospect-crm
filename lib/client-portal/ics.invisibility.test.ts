// npx tsx --test lib/client-portal/ics.invisibility.test.ts
//
// Calendar invitations (.ics) downloaded on an instance under another brand:
// PRODID comes from the instance brand, nothing names the engine, and the file
// is valid iCalendar (PRODID is a required property, not a bare value line).

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HIDDEN_TERMS, findTerms } from "@/lib/brand/invisibility";
import { resolveBrand } from "@/lib/brand/resolve";
import { meetingIcs, type ClientMeeting } from "@/lib/client-portal/meetings";
import { generateICS } from "@/app/manager/rdv/_lib/formatters";

for (const k of ["APP_URL", "NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL"]) delete process.env[k];

const TERMS = [...DEFAULT_HIDDEN_TERMS, "suzali"];

const brand = resolveBrand({
    name: "Allô SDR",
    productName: "Allô SDR",
    companyName: "Allo SDR SAS",
    companyShortName: "Allô SDR",
    senderName: "Allô SDR",
    notificationsAddress: "notifications@allosdr.fr",
    supportAddress: "support@allosdr.fr",
    appUrl: "https://app.allosdr.fr",
    website: "https://allosdr.fr",
    emailDomains: ["allosdr.fr"],
});

const meeting = {
    id: "act_1",
    createdAt: "2027-01-05T10:00:00Z",
    callbackDate: "2027-01-12T09:30:00Z",
    contact: {
        id: "c1",
        firstName: "Claire",
        lastName: "Martin",
        title: "DAF",
        email: "claire@acme.fr",
        company: { id: "co1", name: "Acme" },
    },
    campaign: { id: "cp1", name: "Q1", mission: { id: "m1", name: "Lancement Q1" } },
    meetingType: "VISIO",
    meetingJoinUrl: "https://meet.example.com/abc",
} satisfies ClientMeeting;

function lines(ics: string): string[] {
    return ics.split("\r\n");
}

function assertClean(text: string, where: string) {
    const hits = findTerms(text, TERMS, "sample", where);
    assert.deepEqual(hits, [], `${where}: ${hits.map((h) => `${h.term} « ${h.excerpt} »`).join(" | ")}`);
}

test("client portal .ics: PRODID from the brand, no engine name, no organizer", () => {
    const ics = meetingIcs(meeting, brand, new Date("2027-01-05T10:00:00Z"));
    assertClean(ics, "ics:client-portal");
    const l = lines(ics);
    assert.equal(l[0], "BEGIN:VCALENDAR");
    assert.ok(l.includes("PRODID:-//Allô SDR//RDV//FR"), l.join("\n"));
    assert.ok(l.every((x) => /^[A-Z-]+[:;]/.test(x)), "every line is a property");
    assert.ok(!l.some((x) => x.startsWith("ORGANIZER")));
    // The UID carries no domain of the engine.
    assert.ok(l.includes("UID:act_1@rdv"));
});

test("the check bites: the stock brand's .ics is caught", () => {
    const ics = meetingIcs(meeting, resolveBrand(null));
    assert.ok(findTerms(ics, TERMS, "sample", "ics").length > 0);
});

test("manager SAS .ics carries no engine name", () => {
    const ics = generateICS({ callbackDate: meeting.callbackDate, duration: 30, contact: meeting.contact, company: { name: "Acme" }, meetingJoinUrl: meeting.meetingJoinUrl, meetingType: "VISIO" }, brand);
    assertClean(ics, "ics:manager-rdv");
    assert.ok(ics.includes("-//Allô SDR//RDV//FR"));
});

test(
    "manager SAS .ics: PRODID is a property line",
    () => {
        const ics = generateICS({ callbackDate: meeting.callbackDate, duration: 30, contact: meeting.contact, company: { name: "Acme" } }, brand);
        assert.ok(lines(ics).includes("PRODID:-//Allô SDR//RDV//FR"));
    },
);
