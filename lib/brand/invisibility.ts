// ============================================
// INVISIBILITY CHECK (pure) — find a hidden name in what an instance sends out.
//
// A white-label instance must never show the engine behind it: not in a page, a
// header, a cookie name, a script file or a manifest. scripts/invisibility-check.ts
// fetches a running instance and hands every response to these functions; they
// touch neither the network nor the database, so they are tested directly.
// ============================================

export type InvisibilityHit = {
    /** The URL of the response, and where in it: "body", "header:<name>" or "cookie". */
    url: string;
    where: string;
    term: string;
    /** About sixty characters around the hit, on one line. */
    excerpt: string;
};

/** Names that must not appear on an instance run under another brand, unless the caller gives its own. */
export const DEFAULT_HIDDEN_TERMS = ["suzalink", "captain prospect", "captainprospect"];

/** Lower case, accents removed, so "Suzalink", "SUZALINK" and "suzalink.com" all match "suzalink". */
function fold(s: string): string {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Parses "a, b ,c" into clean terms; an empty list falls back to the defaults. */
export function parseTerms(raw: string | undefined | null): string[] {
    const terms = (raw ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    return terms.length ? terms : [...DEFAULT_HIDDEN_TERMS];
}

/** Every occurrence of every term in `text`, with a short excerpt. */
export function findTerms(text: string, terms: string[], url: string, where: string): InvisibilityHit[] {
    const hay = fold(text);
    const hits: InvisibilityHit[] = [];
    for (const term of terms) {
        const needle = fold(term);
        if (!needle) continue;
        let from = 0;
        for (;;) {
            const i = hay.indexOf(needle, from);
            if (i === -1) break;
            const start = Math.max(0, i - 30);
            const end = Math.min(text.length, i + needle.length + 30);
            hits.push({ url, where, term, excerpt: text.slice(start, end).replace(/\s+/g, " ").trim() });
            from = i + needle.length;
        }
    }
    return hits;
}

/** Hits in the headers of one response. Header names count too (a vendor prefix gives an engine away). */
export function scanHeaders(headers: Iterable<[string, string]>, terms: string[], url: string): InvisibilityHit[] {
    const hits: InvisibilityHit[] = [];
    for (const [name, value] of headers) {
        const where = name.toLowerCase() === "set-cookie" ? "cookie" : `header:${name.toLowerCase()}`;
        hits.push(...findTerms(`${name}: ${value}`, terms, url, where));
    }
    return hits;
}

/**
 * Same-origin files an HTML page loads or links to: scripts, stylesheets, icons,
 * manifest, preloads. Absolute URLs on another origin are left out (a CDN is not
 * this instance's output); relative ones are resolved against `pageUrl`.
 */
export function assetUrls(html: string, pageUrl: string): string[] {
    const origin = new URL(pageUrl).origin;
    const out = new Set<string>();
    const re = /<(script|link)\b[^>]*?\b(src|href)\s*=\s*["']([^"']+)["'][^>]*>/gi;
    for (const m of html.matchAll(re)) {
        const tag = m[1].toLowerCase();
        const raw = m[3];
        if (tag === "link") {
            const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1].toLowerCase() ?? "";
            if (!/(stylesheet|icon|manifest|preload|modulepreload)/.test(rel)) continue;
        }
        if (raw.startsWith("data:") || raw.startsWith("#")) continue;
        let abs: URL;
        try {
            abs = new URL(raw, pageUrl);
        } catch {
            continue;
        }
        if (abs.origin !== origin) continue;
        abs.hash = "";
        out.add(abs.toString());
    }
    return [...out];
}

/** One line per hit, grouped by URL, for the terminal. */
export function formatReport(hits: InvisibilityHit[]): string {
    if (!hits.length) return "Aucune occurrence.";
    const byUrl = new Map<string, InvisibilityHit[]>();
    for (const h of hits) byUrl.set(h.url, [...(byUrl.get(h.url) ?? []), h]);
    const lines: string[] = [];
    for (const [url, list] of byUrl) {
        lines.push(url);
        for (const h of list.slice(0, 10)) lines.push(`  ${h.where}  «${h.term}»  …${h.excerpt}…`);
        if (list.length > 10) lines.push(`  … et ${list.length - 10} autres`);
    }
    return lines.join("\n");
}
