// npx tsx --test lib/email/tracking.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { classifyHit, decodeClickUrl, engagementOf, injectPixel, signClick, stripTracking, verifyClick, wrapLinks } from "./tracking";
import { renderSignature } from "./signature";
import { findPlaceholders } from "./quick-send";

test("wrapped links are signed and decode back to the original URL", () => {
    const html = `<p>Voir <a href="https://acme.fr/offre?a=1&amp;b=2">l'offre</a>, <a href="mailto:x@y.fr">écrire</a>, <a href="https://acme.fr/unsubscribe">stop</a></p>`;
    const out = wrapLinks(html, "tok-1", "https://track.acme.fr");
    const m = out.match(/href="(https:\/\/track\.acme\.fr\/api\/email\/tracking\/click\?[^"]+)"/);
    assert.ok(m, "the http link is wrapped");
    const params = new URLSearchParams(m![1].split("?")[1].replace(/&amp;/g, "&"));
    const target = decodeClickUrl(params.get("u")!);
    assert.equal(target, "https://acme.fr/offre?a=1&b=2");
    assert.ok(verifyClick("tok-1", target!, params.get("s")!));
    assert.ok(out.includes('href="mailto:x@y.fr"'), "mailto untouched");
    assert.ok(out.includes('href="https://acme.fr/unsubscribe"'), "unsubscribe untouched");
});

test("a click URL that was not signed by us is refused", () => {
    const sig = signClick("tok-1", "https://acme.fr");
    assert.equal(verifyClick("tok-1", "https://evil.example", sig), false);
    assert.equal(verifyClick("tok-2", "https://acme.fr", sig), false);
    assert.equal(decodeClickUrl(Buffer.from("javascript:alert(1)").toString("base64url")), null);
});

test("stripTracking removes the pixel and unwraps both link formats", () => {
    const wrapped = injectPixel(wrapLinks(`<a href="https://acme.fr">x</a>`, "tok", "https://t.io"), "tok", "https://t.io");
    const legacy = `<a href="https://crm.io/api/email/tracking/click?eid=e1&url=${encodeURIComponent("https://old.fr/p")}&lid=0">y</a>`;
    const clean = stripTracking(wrapped + legacy);
    assert.ok(!clean.includes("tracking/open"));
    assert.ok(!clean.includes("tracking/click"));
    assert.ok(clean.includes('href="https://acme.fr"'));
    assert.ok(clean.includes('href="https://old.fr/p"'));
});

test("machine hits are told apart from people", () => {
    const sentAt = new Date("2026-12-11T09:00:00Z");
    const later = new Date("2026-12-11T10:00:00Z");
    const ua = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36";
    assert.equal(classifyHit({ type: "OPEN", sentAt, at: later, userAgent: ua, fromCrmUser: false }).isMachine, false);
    assert.equal(classifyHit({ type: "OPEN", sentAt, at: later, userAgent: ua, fromCrmUser: true }).isMachine, true);
    assert.equal(classifyHit({ type: "OPEN", sentAt, at: new Date(sentAt.getTime() + 3000), userAgent: ua, fromCrmUser: false }).isMachine, true);
    assert.equal(classifyHit({ type: "OPEN", sentAt, at: later, userAgent: "Mozilla/5.0 via ggpht.com GoogleImageProxy", fromCrmUser: false }).isMachine, false);
    assert.equal(classifyHit({ type: "CLICK", sentAt, at: later, userAgent: "Mimecast-Scanner", fromCrmUser: false }).isMachine, true);
    assert.equal(classifyHit({ type: "CLICK", sentAt, at: later, userAgent: ua, fromCrmUser: false, recentClicks: 3 }).isMachine, true);
});

test("engagement levels", () => {
    assert.equal(engagementOf({ status: "SENT" }), "SENT");
    assert.equal(engagementOf({ status: "OPENED", humanOpenCount: 1 }), "OPENED");
    assert.equal(engagementOf({ status: "CLICKED", humanOpenCount: 1, humanClickCount: 1 }), "ENGAGED");
    assert.equal(engagementOf({ status: "SENT", replied: true }), "REPLIED");
});

test("signatures are escaped, filled, and drop lines whose field is empty", () => {
    const html = renderSignature(
        "{{senderName}}\n{{senderTitle}}, {{clientName}}\n{{senderPhone}}\nhttps://acme.fr <b>x</b>",
        { senderName: "Sarah Martin", senderTitle: "", clientName: "Acme", senderPhone: "" },
        "https://cdn.acme.fr/logo.png",
    );
    assert.ok(html.includes("<strong>Sarah Martin</strong>"));
    assert.ok(html.includes("<br>Acme<br>"), "no leading comma when the title is empty");
    assert.ok(!html.includes("senderPhone"));
    assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt;"), "typed HTML is escaped");
    assert.ok(html.includes('<a href="https://acme.fr"'));
    assert.ok(html.includes('src="https://cdn.acme.fr/logo.png"'));
    assert.equal(renderSignature("{{senderPhone}}", { senderPhone: "" }), "");
    assert.ok(!renderSignature("x", {}, "http://insecure/logo.png").includes("<img"), "only https logos");
});

test("placeholders left in a template are found", () => {
    assert.deepEqual(findPlaceholders("Bonjour [prénom], suite à XXX"), ["[prénom]", "XXX"]);
    assert.deepEqual(findPlaceholders("Bonjour Paul"), []);
});
