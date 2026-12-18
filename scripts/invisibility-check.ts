/**
 * Invisibility check — is the engine's name anywhere in what a running instance sends out?
 *
 *   npm run invisibility:check -- --url https://app.example.com
 *   npm run invisibility:check -- --url http://localhost:5000 --terms "Suzalink,Captain Prospect"
 *   npm run invisibility:check -- --url … --paths "/sdr/action,/manager/rdv" --cookie "next-auth.session-token=…"
 *
 * For each page it reads the status line, every header (cookie names included) and the
 * body, then the same-origin scripts, stylesheets, icons and manifest that page loads.
 * Exit 1 when a term is found, so a deployment can stop on it.
 *
 * Terms: --terms, else the INVISIBILITY_TERMS variable, else lib/brand/invisibility
 * DEFAULT_HIDDEN_TERMS. Pages: --paths, else the public ones below. With --cookie, a signed-in
 * session is sent too, so the role pages can be checked; the cookie is never printed.
 *
 * Not covered here: emails, PDFs, calendar invitations and call announcements. They are
 * produced by jobs, not pages, and need their own check (docs/plans/2026-12-14-allosdr-reseau.md).
 */

import { assetUrls, findTerms, formatReport, parseTerms, scanHeaders, type InvisibilityHit } from "../lib/brand/invisibility";

const PUBLIC_PATHS = ["/", "/login", "/blocked", "/unauthorized", "/api/public-config", "/manifest.webmanifest", "/robots.txt"];
const MAX_ASSETS = 300;
const TEXT_TYPES = /(text\/|javascript|json|xml|svg|webmanifest)/i;

function arg(name: string): string | undefined {
    const args = process.argv.slice(2);
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
}

async function fetchOne(url: string, cookie: string | undefined) {
    const res = await fetch(url, { redirect: "manual", headers: cookie ? { cookie } : {} });
    const type = res.headers.get("content-type") ?? "";
    const body = TEXT_TYPES.test(type) ? await res.text() : "";
    return { res, type, body };
}

async function main() {
    const base = arg("url");
    if (!base) {
        console.error("Indiquez l'instance : --url https://app.exemple.com");
        process.exit(2);
    }
    const terms = parseTerms(arg("terms") ?? process.env.INVISIBILITY_TERMS);
    const paths = (arg("paths") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
    const cookie = arg("cookie") ?? process.env.INVISIBILITY_COOKIE;
    const pages = (paths.length ? paths : PUBLIC_PATHS).map((p) => new URL(p, base).toString());

    console.log(`Instance : ${new URL(base).origin}`);
    console.log(`Termes cherchés : ${terms.join(", ")}`);

    const hits: InvisibilityHit[] = [];
    const assets = new Set<string>();
    const failures: string[] = [];

    for (const url of pages) {
        try {
            const { res, type, body } = await fetchOne(url, cookie);
            console.log(`  ${res.status}  ${url}`);
            hits.push(...scanHeaders(res.headers.entries(), terms, url));
            hits.push(...findTerms(body, terms, url, "body"));
            const location = res.headers.get("location");
            if (location) hits.push(...findTerms(location, terms, url, "redirect"));
            if (/html/i.test(type)) for (const a of assetUrls(body, url)) assets.add(a);
        } catch (e) {
            failures.push(`${url} : ${(e as Error).message}`);
        }
    }

    const list = [...assets].slice(0, MAX_ASSETS);
    for (const url of list) {
        try {
            const { res, body } = await fetchOne(url, cookie);
            hits.push(...scanHeaders(res.headers.entries(), terms, url));
            hits.push(...findTerms(body, terms, url, "body"));
        } catch (e) {
            failures.push(`${url} : ${(e as Error).message}`);
        }
    }
    console.log(`Fichiers liés lus : ${list.length}${assets.size > MAX_ASSETS ? ` (sur ${assets.size})` : ""}`);

    console.log("");
    console.log(formatReport(hits));
    if (failures.length) {
        console.log("");
        console.log(`Non lus (${failures.length}) :`);
        for (const f of failures) console.log(`  ${f}`);
    }
    // A page we could not read is not a clean page.
    process.exit(hits.length || failures.length ? 1 : 0);
}

main();
