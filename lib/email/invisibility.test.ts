// npx tsx --test lib/email/invisibility.test.ts
//
// Emails sent by an instance under another brand never name the engine: every
// name, link and footer comes from the instance brand (BrandSettings), and the
// tracked links point at the instance's own URL read at runtime.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HIDDEN_TERMS, findTerms } from "@/lib/brand/invisibility";
import { brandSenderOf, resolveBrand } from "@/lib/brand/resolve";
import { buildRdvEmailFromCustomTemplate, buildRdvNotificationEmail, defaultRdvTemplateHtml, DEFAULT_RDV_TEMPLATE_SUBJECT } from "@/lib/email/templates/rdv-notification";
import { DEFAULT_PASSWORD_OTP_HTML, DEFAULT_PASSWORD_RECOVERY_HTML, defaultPasswordOtpSubject, defaultPasswordRecoverySubject } from "@/lib/email/templates/security-auth";
import { buildSupportReplyEmail } from "@/lib/email/templates/support-reply";
import { compileBlocksToHtml } from "@/lib/broadcast/compiler";
import { systemBroadcastDefinitions } from "@/lib/broadcast/types";
import { buildOnboardingEmailHtml } from "@/lib/vault/onboardingEmail";
import { injectPixel, wrapLinks } from "@/lib/email/tracking";

const APP_ENV = ["APP_URL", "NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL", "EMAIL_TRACKING_DOMAIN"];
for (const k of APP_ENV) delete process.env[k];

/** The engine's names, its legal entity and its domains (brand/brand.config.ts defaults). */
const TERMS = [...DEFAULT_HIDDEN_TERMS, "suzali", "Plateforme d'exécution commerciale"];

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

function assertClean(text: string, where: string) {
    const hits = findTerms(text, TERMS, "sample", where);
    assert.deepEqual(hits, [], `${where}: ${hits.map((h) => `${h.term} « ${h.excerpt} »`).join(" | ")}`);
}

const meeting = {
    contactFirstName: "Claire",
    contactLastName: "Martin",
    companyName: "Acme",
    missionName: "Lancement Q1",
    scheduledAt: new Date("2027-01-12T09:30:00Z"),
    meetingType: "VISIO" as const,
    meetingChannel: "CALL" as const,
    meetingJoinUrl: "https://meet.example.com/abc",
};

test("the brand under test resolves without the engine's defaults", () => {
    assert.equal(brand.appUrl, "https://app.allosdr.fr");
    assert.equal(brandSenderOf(brand), "Allô SDR <notifications@allosdr.fr>");
    assertClean(brandSenderOf(brand), "header:from");
});

test("the check bites: the stock brand's email is caught", () => {
    const { html } = buildRdvNotificationEmail(meeting, resolveBrand(null));
    assert.ok(findTerms(html, TERMS, "sample", "html").length > 0);
});

test("RDV notification emails (every variant) carry only the instance brand", () => {
    for (const variant of ["new", "rescheduled", "cancelled", "feedback", "absent"] as const) {
        const { subject, html } = buildRdvNotificationEmail({ ...meeting, variant, previousScheduledAt: new Date("2027-01-10T09:30:00Z") }, brand);
        assertClean(subject, `rdv:${variant}:subject`);
        assertClean(html, `rdv:${variant}:html`);
        assert.ok(html.includes("Allô SDR"), `rdv:${variant} names the instance`);
        assert.ok(html.includes("https://app.allosdr.fr"), `rdv:${variant} links to the instance`);
    }
    const custom = buildRdvEmailFromCustomTemplate(DEFAULT_RDV_TEMPLATE_SUBJECT, defaultRdvTemplateHtml(brand), meeting, brand);
    assertClean(custom.subject, "rdv:custom:subject");
    assertClean(custom.html, "rdv:custom:html");
    assert.ok(custom.html.includes("https://app.allosdr.fr/client/portal/meetings"));
});

test("password recovery, OTP and support reply emails", () => {
    assertClean(defaultPasswordRecoverySubject(brand), "recovery:subject");
    assertClean(defaultPasswordOtpSubject(brand), "otp:subject");
    // The bodies are brand-free on purpose: the subject carries the name.
    assertClean(DEFAULT_PASSWORD_RECOVERY_HTML, "recovery:html");
    assertClean(DEFAULT_PASSWORD_OTP_HTML, "otp:html");
    const support = buildSupportReplyEmail({ prenom: "Claire", nomEntreprise: "Acme", supportUrl: "https://app.allosdr.fr/client/portal" });
    for (const [k, v] of Object.entries(support)) assertClean(v, `support:${k}`);
});

test("system broadcasts compiled in the instance brand", () => {
    const defs = systemBroadcastDefinitions(brand);
    assert.ok(defs.length > 0);
    for (const def of defs) {
        assertClean(def.defaultSubject, `broadcast:${def.key}:subject`);
        assertClean(compileBlocksToHtml(def.defaultSubject, def.defaultBlocks, undefined, brand), `broadcast:${def.key}:html`);
    }
});

test("portal access email", () => {
    const html = buildOnboardingEmailHtml(
        {
            recipientName: "Claire",
            clientName: "Acme",
            login: "claire@acme.fr",
            password: "x",
            loginUrl: "https://app.allosdr.fr/login",
            bookingLink: null,
            intro: null,
            senderName: "Camille",
        },
        brand,
    );
    assertClean(html, "onboarding:html");
    assert.ok(html.includes("Allô SDR"));
});

test("tracked links and the open pixel point at the instance URL read at runtime", () => {
    process.env.APP_URL = "https://app.allosdr.fr";
    try {
        const body = injectPixel(wrapLinks(`<p><a href="https://acme.fr/offre">offre</a></p>`, "tok"), "tok");
        assertClean(body, "tracking");
        assert.match(body, /https:\/\/app\.allosdr\.fr\/api\/email\/tracking\/click\?/);
        assert.match(body, /https:\/\/app\.allosdr\.fr\/api\/email\/tracking\/open\?/);
    } finally {
        delete process.env.APP_URL;
    }
});
