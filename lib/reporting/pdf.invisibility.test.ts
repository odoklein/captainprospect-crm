// npx tsx --test lib/reporting/pdf.invisibility.test.ts
//
// PDFs produced on an instance under another brand: the drawn text and the
// document metadata (Title, Author, Creator, Producer) never name the engine.
// pdfkit draws the standard fonts as WinAnsi hex strings inside Flate streams:
// the streams are inflated and the strings decoded, so the check reads what a
// viewer shows, not only the raw bytes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { PDFDocument as PdfLib } from "pdf-lib";
import { DEFAULT_HIDDEN_TERMS, findTerms } from "@/lib/brand/invisibility";
import { resolveBrand } from "@/lib/brand/resolve";
import type { Brand } from "@/lib/brand/types";
import { generateClientReportPdf } from "@/lib/reporting/pdf";
import { renderAssistantPdf } from "@/lib/assistant/pdf/render";

for (const k of ["APP_URL", "NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL"]) delete process.env[k];

const TERMS = [...DEFAULT_HIDDEN_TERMS, "suzali"];

const brand = resolveBrand({
    name: "Allô SDR",
    productName: "Allô SDR",
    tagline: "Des RDV B2B validés",
    companyName: "Allo SDR SAS",
    companyShortName: "Allô SDR",
    senderName: "Allô SDR",
    notificationsAddress: "notifications@allosdr.fr",
    supportAddress: "support@allosdr.fr",
    appUrl: "https://app.allosdr.fr",
    website: "https://allosdr.fr",
    emailDomains: ["allosdr.fr"],
});

function decodeHex(hex: string): string {
    const bytes = Buffer.from(hex.replace(/\s+/g, ""), "hex");
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        // UTF-16BE with BOM (pdfkit's encoding for non-ASCII metadata).
        const swapped = Buffer.from(bytes.subarray(2));
        swapped.swap16();
        return swapped.toString("utf16le");
    }
    return bytes.toString("latin1");
}

/** Everything readable in a PDF: raw bytes, inflated streams, and every hex string decoded. */
function readablePdf(buf: Buffer): string {
    const raw = buf.toString("latin1");
    const parts = [raw];
    const re = /stream\r?\n/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) {
        const start = m.index + m[0].length;
        const end = raw.indexOf("endstream", start);
        if (end < 0) break;
        try {
            parts.push(inflateSync(buf.subarray(start, end)).toString("latin1"));
        } catch {
            // not Flate (an image): skip
        }
        re.lastIndex = end;
    }
    const all = parts.join("\n");
    const decoded = [...all.matchAll(/<([0-9a-fA-F\s]{2,})>/g)].map((x) => decodeHex(x[1]));
    return `${all}\n${decoded.join("")}`;
}

function assertClean(text: string, where: string) {
    const hits = findTerms(text, TERMS, "sample", where);
    assert.deepEqual(hits, [], `${where}: ${hits.map((h) => `${h.term} « ${h.excerpt} »`).join(" | ")}`);
}

async function assertMetadata(buf: Buffer, b: Brand, where: string) {
    const pdf = await PdfLib.load(buf, { updateMetadata: false });
    const meta = { title: pdf.getTitle(), author: pdf.getAuthor(), creator: pdf.getCreator(), producer: pdf.getProducer() };
    for (const [k, v] of Object.entries(meta)) assertClean(v ?? "", `${where}:${k}`);
    return meta;
}

const report = {
    clientName: "Acme",
    missionLabel: "Lancement Q1",
    periodLabel: "Janvier 2027",
    generatedDate: "31 janvier 2027",
    meetingsBooked: 12,
    meetingsDelta: 3,
    contactsReached: 340,
    qualifiedLeads: 20,
    opportunities: 5,
    conversionRate: 3.5,
    meetingsByPeriod: [
        { label: "S1", count: 2 },
        { label: "S2", count: 4 },
        { label: "S3", count: 6 },
    ],
    missions: [{ id: "m1", name: "Lancement Q1", isActive: true, objective: "RDV DAF", startDate: "2027-01-01", endDate: "2027-03-31", sdrCount: 2 }],
};

test("client report PDF: text and metadata in the instance brand", async () => {
    const buf = await generateClientReportPdf(report, brand);
    const text = readablePdf(buf);
    assertClean(text, "report:text");
    assert.ok(text.includes("Allô SDR"), "the footer names the instance (the extraction reads drawn text)");
    const meta = await assertMetadata(buf, brand, "report");
    assert.equal(meta.author, "Allô SDR");
    assert.equal(meta.creator, "Allô SDR");
});

test("the check bites: the stock brand's report is caught", async () => {
    const buf = await generateClientReportPdf(report, resolveBrand(null));
    assert.ok(findTerms(readablePdf(buf), TERMS, "sample", "pdf").length > 0);
});

test("assistant PDF: text and metadata in the instance brand", async () => {
    const buf = await renderAssistantPdf({
        title: "Bilan Acme",
        subtitle: "Mission Lancement Q1",
        generatedAt: new Date("2027-01-31T10:00:00Z"),
        brand,
        sections: [{ heading: "Résumé", markdown: "Douze **RDV** ce mois, dont cinq opportunités.", visuals: [] }],
    });
    const text = readablePdf(buf);
    assertClean(text, "assistant:text");
    assert.ok(text.includes("Allô SDR"));
    const meta = await assertMetadata(buf, brand, "assistant");
    assert.equal(meta.author, "Allô SDR");
});
