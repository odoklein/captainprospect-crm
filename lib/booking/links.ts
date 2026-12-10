// ============================================
// Calendar links: the one rule for reading and checking them.
//
// A link lives in one of two places: Client.bookingUrl (the company's general
// calendar) and ClientInterlocuteur.bookingLinks (each commercial's calendars,
// a JSON array of BookingLink). Every screen, e-mail and tool reads them through
// this file, so none of them can disagree about the shape again.
// Safe to import from the browser.
// ============================================

import { z } from "zod";

export interface BookingLink {
    label: string;
    url: string;
    durationMinutes: number;
}

export const DEFAULT_LINK_LABEL = "Rendez-vous";
export const DEFAULT_LINK_MINUTES = 30;
export const BOOKING_URL_ERROR = "Lien invalide. Collez l’adresse complète, par exemple https://calendly.com/votre-nom";

/**
 * The address to store, or null when the text is not a web link. A missing
 * "https://" is added; anything that is not http(s) is refused, since the link
 * is later opened and embedded in the booking screen.
 */
export function parseBookingUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    let value = raw.trim();
    if (!value || /\s/.test(value)) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return null;
    return value;
}

/** Everything saved for a commercial, valid or not (an editor must show a typo to let it be fixed). */
export function readBookingLinks(json: unknown): BookingLink[] {
    if (!Array.isArray(json)) return [];
    return json.flatMap((entry: unknown) => {
        const item = (typeof entry === "string" ? { url: entry } : entry) as
            | { label?: unknown; url?: unknown; value?: unknown; durationMinutes?: unknown }
            | null;
        if (!item || typeof item !== "object") return [];
        const url = [item.url, item.value].find((v): v is string => typeof v === "string" && v.trim() !== "");
        if (!url) return [];
        const minutes = item.durationMinutes;
        return [{
            label: typeof item.label === "string" ? item.label : "",
            url: url.trim(),
            durationMinutes: typeof minutes === "number" && minutes > 0 ? minutes : DEFAULT_LINK_MINUTES,
        }];
    });
}

/** Only the links that can be opened: what booking screens and e-mails use. */
export function usableBookingLinks(json: unknown): BookingLink[] {
    return readBookingLinks(json).flatMap((link) => {
        const url = parseBookingUrl(link.url);
        return url ? [{ ...link, url }] : [];
    });
}

/**
 * Microsoft Bookings, Outlook and Teams refuse to be framed by another site, so
 * their links open in a new tab instead of inside the CRM.
 */
const NON_EMBEDDABLE_HOST_RE = /(^|\.)(bookings\.cloud\.microsoft|outlook\.office(365)?\.com|teams\.microsoft\.com)$/i;

export function isEmbeddableBookingUrl(raw: string): boolean {
    try {
        return !NON_EMBEDDABLE_HOST_RE.test(new URL(raw).hostname);
    } catch {
        return false;
    }
}

/** A link field that may be left empty ("" clears it). */
export const optionalBookingUrlSchema = z.string().transform((raw, ctx) => {
    if (!raw.trim()) return "";
    const url = parseBookingUrl(raw);
    if (url) return url;
    ctx.addIssue({ code: "custom", message: BOOKING_URL_ERROR });
    return z.NEVER;
});

export const bookingLinkSchema = z.object({
    label: z.string().max(80).transform((v) => v.trim() || DEFAULT_LINK_LABEL),
    url: z.string().transform((raw, ctx) => {
        const url = parseBookingUrl(raw);
        if (url) return url;
        ctx.addIssue({ code: "custom", message: BOOKING_URL_ERROR });
        return z.NEVER;
    }),
    durationMinutes: z.number().int().min(5).max(480),
});

export const bookingLinksSchema = z.array(bookingLinkSchema).max(20);
