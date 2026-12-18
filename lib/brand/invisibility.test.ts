import { test } from "node:test";
import assert from "node:assert/strict";
import { assetUrls, DEFAULT_HIDDEN_TERMS, findTerms, formatReport, parseTerms, scanHeaders } from "./invisibility";

test("terms: comma list, trimmed; empty falls back to the defaults", () => {
    assert.deepEqual(parseTerms(" Foo , bar,, "), ["Foo", "bar"]);
    assert.deepEqual(parseTerms(""), DEFAULT_HIDDEN_TERMS);
    assert.deepEqual(parseTerms(undefined), DEFAULT_HIDDEN_TERMS);
});

test("findTerms ignores case and accents and finds every occurrence", () => {
    const text = "Bienvenue sur SUZALINK. Écrivez à support@suzalink.com — Suzâlink";
    const hits = findTerms(text, ["suzalink"], "https://x/", "body");
    assert.equal(hits.length, 3);
    assert.ok(hits[1].excerpt.includes("support@suzalink.com"));
    assert.equal(findTerms("Allô SDR", ["suzalink"], "u", "body").length, 0);
});

test("a multi-word term matches as written", () => {
    assert.equal(findTerms("by Captain Prospect", ["captain prospect"], "u", "body").length, 1);
    assert.equal(findTerms("captain of prospect", ["captain prospect"], "u", "body").length, 0);
});

test("headers: values, names and cookies are all checked", () => {
    const hits = scanHeaders(
        [
            ["x-powered-by", "Suzalink"],
            ["x-suzalink-version", "3"],
            ["set-cookie", "suzalink_pref=1; Path=/"],
            ["content-type", "text/html"],
        ],
        ["suzalink"],
        "https://x/",
    );
    assert.deepEqual(
        hits.map((h) => h.where),
        ["header:x-powered-by", "header:x-suzalink-version", "cookie"],
    );
});

test("assetUrls keeps same-origin scripts, styles, icons and manifest only", () => {
    const html = `
      <link rel="stylesheet" href="/_next/static/css/a.css">
      <link rel="icon" href="/brand/favicon.png">
      <link rel="manifest" href="manifest.webmanifest">
      <link rel="canonical" href="/login">
      <link rel="preconnect" href="https://fonts.gstatic.com">
      <script src="/_next/static/chunks/main.js#x"></script>
      <script src="https://cdn.example.com/lib.js"></script>
      <script>inline()</script>
      <img src="/logo.png">`;
    assert.deepEqual(assetUrls(html, "https://app.example.com/auth/login"), [
        "https://app.example.com/_next/static/css/a.css",
        "https://app.example.com/brand/favicon.png",
        "https://app.example.com/auth/manifest.webmanifest",
        "https://app.example.com/_next/static/chunks/main.js",
    ]);
});

test("report groups by URL and says so when clean", () => {
    assert.equal(formatReport([]), "Aucune occurrence.");
    const r = formatReport(findTerms("a suzalink b", ["suzalink"], "https://x/login", "body"));
    assert.ok(r.startsWith("https://x/login\n  body  «suzalink»"));
});
