// ============================================
// EMAIL TRACKING — pixel, signed click links, machine detection, stripping.
//
// Links are wrapped BEFORE the email leaves (the prospect gets the tracked
// links) and every click URL carries an HMAC: /api/email/tracking/click only
// redirects to a URL we signed, so it can't be used as an open redirect.
// The copy stored in the CRM is the clean one; stripTracking() also cleans
// rows stored before this change.
// ============================================

import { createHash, createHmac, timingSafeEqual } from "crypto";
import { runtimeAppUrl, runtimeEnv } from "@/lib/runtime-config/env";

const PIXEL_PATH = "/api/email/tracking/open";
const CLICK_PATH = "/api/email/tracking/click";

function secret(): string {
    return process.env.EMAIL_TRACKING_SECRET || process.env.NEXTAUTH_SECRET || "cp-email-tracking";
}

// Read at request time (lib/runtime-config/env): a literal process.env.NEXT_PUBLIC_APP_URL is
// inlined at build, so every instance's tracked links would point at the build machine's domain.
export function trackingBaseUrl(trackingDomain?: string | null): string {
    return (
        trackingDomain ||
        runtimeEnv("EMAIL_TRACKING_DOMAIN") ||
        runtimeAppUrl() ||
        "http://localhost:3000"
    ).replace(/\/+$/, "");
}

// ── Signed click links ───────────────────────────────────────────────

function b64url(input: string): string {
    return Buffer.from(input, "utf8").toString("base64url");
}

export function signClick(token: string, url: string): string {
    return createHmac("sha256", secret()).update(`${token}\n${url}`).digest("base64url").slice(0, 22);
}

export function verifyClick(token: string, url: string, sig: string): boolean {
    const expected = Buffer.from(signClick(token, url));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Decodes the `u` parameter of a click link (base64url of the target URL). */
export function decodeClickUrl(u: string): string | null {
    try {
        const url = Buffer.from(u, "base64url").toString("utf8");
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? url : null;
    } catch {
        return null;
    }
}

export function clickUrl(base: string, token: string, url: string): string {
    return `${base}${CLICK_PATH}?t=${encodeURIComponent(token)}&u=${b64url(url)}&s=${signClick(token, url)}`;
}

/**
 * Wraps http(s) links of an HTML body so clicks are recorded. mailto:, tel:,
 * anchors and unsubscribe links are left alone.
 */
export function wrapLinks(html: string, token: string, trackingDomain?: string | null): string {
    const base = trackingBaseUrl(trackingDomain);
    return html.replace(/<a\s([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>/gi, (match, before: string, _q: string, href: string, after: string) => {
        const raw = href.trim().replace(/&amp;/g, "&");
        const lower = raw.toLowerCase();
        if (!/^https?:\/\//.test(lower)) return match;
        if (lower.includes(CLICK_PATH) || lower.includes("unsubscribe") || lower.includes("desinscri")) return match;
        return `<a ${before}href="${clickUrl(base, token, raw).replace(/&/g, "&amp;")}"${after}>`;
    });
}

export function injectPixel(html: string, token: string, trackingDomain?: string | null): string {
    const pixel = `<img src="${trackingBaseUrl(trackingDomain)}${PIXEL_PATH}?id=${encodeURIComponent(token)}" width="1" height="1" style="display:none;border:0" alt="" />`;
    return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${pixel}</body>`) : html + pixel;
}

/**
 * Removes our pixel and unwraps our click links, for rendering a stored email
 * in the CRM (no self-opens) or for resending it. Handles both the signed
 * links and the old `eid=…&url=…` ones.
 */
export function stripTracking(html: string): string;
export function stripTracking(html: string | null | undefined): string | undefined;
export function stripTracking(html: string | null | undefined): string | undefined {
    if (!html) return html ?? undefined;
    return html
        .replace(/<img[^>]+\/api\/email\/tracking\/open[^>]*>/gi, "")
        .replace(/(["'])([^"']*\/api\/email\/tracking\/click\?[^"']*)\1/gi, (match, q: string, link: string) => {
            const qs = link.split("?")[1]?.replace(/&amp;/g, "&") ?? "";
            const params = new URLSearchParams(qs);
            const u = params.get("u");
            const legacy = params.get("url");
            const target = u ? decodeClickUrl(u) : legacy;
            return target ? `${q}${target.replace(/&/g, "&amp;")}${q}` : match;
        });
}

// ── Who opened: a person, a machine, or us ───────────────────────────

const MACHINE_UA =
    /bot|crawl|spider|slurp|preview|scanner|python|curl|wget|go-http|java\/|okhttp|headless|phantom|barracuda|mimecast|proofpoint|forcepoint|symantec|trendmicro|sophos|fortinet|cisco|ironport|safelinks|linkchecker|urlscan|axios|node-fetch|libwww/i;

/** Human proxies: they fetch the image when the person opens the message. */
const HUMAN_PROXY_UA = /GoogleImageProxy|YahooMailProxy|ggpht\.com/i;

export interface HitContext {
    type: "OPEN" | "CLICK";
    sentAt: Date | null;
    at: Date;
    userAgent: string | null;
    /** The request carries a CRM session cookie: one of us viewing it. */
    fromCrmUser: boolean;
    /** Clicks on the same email in the last 2 seconds (link scanners click everything). */
    recentClicks?: number;
}

export function classifyHit(ctx: HitContext): { isMachine: boolean; reason: string | null } {
    if (ctx.fromCrmUser) return { isMachine: true, reason: "Ouvert dans le CRM" };
    const ua = ctx.userAgent ?? "";
    if (!ua || ua === "unknown") return { isMachine: true, reason: "Sans navigateur" };
    if (HUMAN_PROXY_UA.test(ua)) return { isMachine: false, reason: null };
    if (MACHINE_UA.test(ua)) return { isMachine: true, reason: "Robot ou antivirus" };
    const age = ctx.sentAt ? (ctx.at.getTime() - ctx.sentAt.getTime()) / 1000 : Infinity;
    // Security gateways open and click within seconds of delivery.
    if (ctx.type === "OPEN" && age < 10) return { isMachine: true, reason: "Ouvert à la réception" };
    if (ctx.type === "CLICK" && age < 30) return { isMachine: true, reason: "Cliqué à la réception" };
    if (ctx.type === "CLICK" && (ctx.recentClicks ?? 0) >= 2) return { isMachine: true, reason: "Plusieurs liens en même temps" };
    return { isMachine: false, reason: null };
}

export function hashIp(ip: string | null): string | null {
    if (!ip || ip === "unknown") return null;
    const first = ip.split(",")[0].trim();
    return createHash("sha256").update(`${secret()}:${first}`).digest("hex").slice(0, 24);
}

const SESSION_COOKIES = ["next-auth.session-token", "__Secure-next-auth.session-token"];

export function hasCrmSession(cookieHeader: string | null): boolean {
    if (!cookieHeader) return false;
    return SESSION_COOKIES.some((name) => cookieHeader.includes(`${name}=`));
}

// ── Engagement level shown in the UI ─────────────────────────────────

export type Engagement = "SENT" | "OPENED" | "ENGAGED" | "REPLIED";

export const ENGAGEMENT_LABELS: Record<Engagement, string> = {
    SENT: "Envoyé",
    OPENED: "Ouvert probable",
    ENGAGED: "Engagé",
    REPLIED: "Répondu",
};

export function engagementOf(e: { status: string; humanOpenCount?: number | null; humanClickCount?: number | null; replied?: boolean }): Engagement {
    if (e.replied || e.status === "REPLIED") return "REPLIED";
    if ((e.humanClickCount ?? 0) > 0) return "ENGAGED";
    if ((e.humanOpenCount ?? 0) > 0) return "OPENED";
    return "SENT";
}
