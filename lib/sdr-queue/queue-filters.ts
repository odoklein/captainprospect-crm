// Client-side filtering for the SDR action table (/sdr/action, vue tableau).
// The action-queue API returns the full eligible queue, so every filter here
// runs in memory — instant, no refetch per keystroke.

import { revenueBucketOf, sectorKey, sizeBucketOf, type RevenueBucket, type SizeBucket } from "./company-facets";

export type QueueRowType = "" | "contact" | "company";
export type PhoneScope = "any" | "contact" | "company";
export type PhoneAvailability = "" | "any" | "contact" | "company" | "companyOnly" | "both" | "none";
export type LineType = "" | "mobile" | "landline";

export interface QueueFilters {
    search: string;
    type: QueueRowType;
    priority: string;
    /** "" | ActionResult code | "NONE" (this row) | "UNTOUCHED" (row and company). */
    result: string;
    /** Last-status codes to leave out (e.g. refus catégorique, faux numéro). Empty = nothing excluded. */
    excludeResults: string[];
    channel: string;
    /** Digits typed in the advanced "Numéro" field. */
    phone: string;
    /** Which number `phone` and `lineType` look at ("any" = for `lineType`, the number the table shows). */
    phoneScope: PhoneScope;
    phoneAvailability: PhoneAvailability;
    lineType: LineType;
    /** Company facets (#118): any of the picked values; empty = no filter. sectorKey() values. */
    sectors: string[];
    sizes: SizeBucket[];
    revenues: RevenueBucket[];
}

export const DEFAULT_QUEUE_FILTERS: QueueFilters = {
    search: "",
    type: "contact",
    priority: "",
    result: "",
    excludeResults: [],
    channel: "",
    phone: "",
    phoneScope: "any",
    phoneAvailability: "",
    lineType: "",
    sectors: [],
    sizes: [],
    revenues: [],
};

/** The subset of a queue row the filters read. */
export interface QueueRowLike {
    contactId: string | null;
    contact?: {
        firstName?: string | null;
        lastName?: string | null;
        title?: string | null;
        email?: string | null;
        phone?: string | null;
        /** Secondary numbers (Contact.additionalPhones). */
        additionalPhones?: string[] | null;
    } | null;
    company: {
        name: string;
        industry?: string | null;
        phone?: string | null;
        /** Secondary numbers (Company.customData.additionalPhones). */
        additionalPhones?: string[] | null;
        size?: string | null;
        revenue?: string | null;
    };
    priority: string;
    channel: string;
    missionName?: string;
    lastAction?: { result: string; note?: string | null } | null;
    companyLastAction?: { result: string; note?: string | null } | null;
    /** Server-verified history across contacts and imported company copies. Missing means unknown. */
    hasCompanyHistory?: boolean;
}

/**
 * National significant digits, so "06 12 34 56 78", "+33 6 12 34 56 78" and
 * "0033612345678" all become "612345678". Non-French numbers keep their digits.
 */
export function nationalDigits(raw: string | null | undefined): string {
    if (!raw) return "";
    let d = raw.replace(/\D/g, "");
    // An explicit +33 strips even on a partial number ("+33 6 19" → "619").
    if (d.startsWith("0033")) d = d.slice(4);
    else if (d.startsWith("33") && (d.length > 9 || /^\W*\+/.test(raw))) d = d.slice(2);
    return d.replace(/^0+/, "");
}

function isUsable(raw: string | null | undefined): boolean {
    const n = raw?.replace(/\D/g, "").length ?? 0;
    return n >= 7 && n <= 15;
}

/**
 * Team rule: only French mobiles (+33 6 / +33 7, i.e. 06 / 07) are "mobile";
 * every other usable number is "landline" (standards, 08, foreign numbers).
 * null = no usable number.
 */
export function lineKind(raw: string | null | undefined): "mobile" | "landline" | null {
    // Some fields hold two numbers ("04 84 35 05 06 / 06 40 64 17 66"): mobile if any part is.
    const parts = (raw ?? "").split(/[\/;,|]|\bou\b/i).filter(isUsable);
    if (parts.length === 0) return null;
    return parts.some(isFrenchMobile) ? "mobile" : "landline";
}

function isFrenchMobile(raw: string): boolean {
    // Drop Excel's leading apostrophe and similar junk before reading the prefix.
    const trimmed = raw.trim().replace(/^[^\d+]+/, "");
    if (/^(\+|00)(?!33)/.test(trimmed)) return false;
    const d = nationalDigits(trimmed);
    return d.length === 9 && (d[0] === "6" || d[0] === "7");
}

/** Whether the row has a usable contact line and a usable switchboard. */
export function phonePresence(row: QueueRowLike): { hasContact: boolean; hasCompany: boolean } {
    return { hasContact: lineKind(row.contact?.phone) !== null, hasCompany: lineKind(row.company.phone) !== null };
}

/** The number the table shows and the SDR dials: the contact's, else the company standard. */
export function displayedPhone(row: QueueRowLike): string | null {
    return row.contact?.phone || row.company.phone || null;
}

/** Needle for phone matching; null when the query has too few digits. */
export function phoneNeedle(query: string): string | null {
    const digits = query.replace(/\D/g, "");
    if (digits.length < 3) return null;
    return nationalDigits(query) || digits;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Every number the search and the "Numéro" filter look at, secondary ones included. */
function phonesInScope(row: QueueRowLike, scope: PhoneScope): (string | null | undefined)[] {
    const contactPhones = [row.contact?.phone, ...(row.contact?.additionalPhones ?? [])];
    const companyPhones = [row.company.phone, ...(row.company.additionalPhones ?? [])];
    if (scope === "contact") return contactPhones;
    if (scope === "company") return companyPhones;
    return [...contactPhones, ...companyPhones];
}

function phoneMatches(phones: (string | null | undefined)[], needle: string): boolean {
    return phones.some((p) => !!p && nationalDigits(p).includes(needle));
}

/** Pre-folded search query, built once per filter pass. */
export interface PreparedSearch {
    text: string;
    needle: string | null;
}

export function prepareSearch(query: string): PreparedSearch | null {
    const q = query.trim();
    if (!q) return null;
    return { text: fold(q), needle: phoneNeedle(q) };
}

function rowMatchesSearch(row: QueueRowLike, s: PreparedSearch): boolean {
    if (s.needle && phoneMatches(phonesInScope(row, "any"), s.needle)) return true;
    const haystack = fold([
        row.contact?.firstName,
        row.contact?.lastName,
        row.contact?.title,
        row.contact?.email,
        row.company.name,
        row.company.industry,
        row.lastAction?.note,
        row.missionName,
    ].filter(Boolean).join(" "));
    return s.text.split(/\s+/).every((word) => haystack.includes(word));
}

/** Facets can skip one filter so each chip counts "what you'd get if you picked me". */
export type FacetKey = "type" | "priority" | "phoneAvailability";

export function matchesQueueFilters(
    row: QueueRowLike,
    f: QueueFilters,
    search: PreparedSearch | null,
    skip?: FacetKey,
): boolean {
    if (skip !== "type") {
        if (f.type === "contact" && !row.contactId) return false;
        if (f.type === "company" && row.contactId) return false;
    }
    if (skip !== "priority" && f.priority && row.priority !== f.priority) return false;
    if (f.result) {
        if (f.result === "UNTOUCHED") {
            // Company history includes actions on every sibling contact and by
            // every SDR. An uncalled contact in an already worked company is out.
            if (row.hasCompanyHistory !== false || row.lastAction || row.companyLastAction) return false;
        } else if (f.result === "NONE") {
            if (row.lastAction) return false;
        } else if (row.lastAction?.result !== f.result) return false;
    }
    // Older saved filters predate the exclusion list, hence the "?? []".
    const excluded = f.excludeResults ?? [];
    if (excluded.length > 0 && row.lastAction && excluded.includes(row.lastAction.result)) return false;
    if (f.channel && row.channel !== f.channel) return false;

    if (skip !== "phoneAvailability" && f.phoneAvailability) {
        const { hasContact, hasCompany } = phonePresence(row);
        switch (f.phoneAvailability) {
            case "any": if (!hasContact && !hasCompany) return false; break;
            case "contact": if (!hasContact) return false; break;
            case "company": if (!hasCompany) return false; break;
            case "companyOnly": if (hasContact || !hasCompany) return false; break;
            case "both": if (!hasContact || !hasCompany) return false; break;
            case "none": if (hasContact || hasCompany) return false; break;
        }
    }

    const needle = phoneNeedle(f.phone);
    if (needle && !phoneMatches(phonesInScope(row, f.phoneScope), needle)) return false;
    if (f.lineType) {
        // Judge the number the SDR sees in the row, so a mobile standard behind a
        // fixed contact line (or vice versa) never surfaces under the wrong type.
        const phone = f.phoneScope === "any" ? displayedPhone(row)
            : f.phoneScope === "contact" ? row.contact?.phone : row.company.phone;
        if (lineKind(phone) !== f.lineType) return false;
    }

    // Older saved filters predate the company facets, hence the "?? []".
    if ((f.sectors ?? []).length > 0 && !f.sectors.includes(sectorKey(row.company.industry))) return false;
    if ((f.sizes ?? []).length > 0) {
        const bucket = sizeBucketOf(row.company.size);
        if (!bucket || !f.sizes.includes(bucket)) return false;
    }
    if ((f.revenues ?? []).length > 0) {
        const bucket = revenueBucketOf(row.company.revenue);
        if (!bucket || !f.revenues.includes(bucket)) return false;
    }

    if (search && !rowMatchesSearch(row, search)) return false;
    return true;
}

/** Filters counted in the "Filtres (n)" badge — type and search have their own controls. */
export function countAdvancedFilters(f: QueueFilters): number {
    return [
        f.result,
        (f.excludeResults ?? []).length > 0 ? "excludeResults" : "",
        f.channel,
        phoneNeedle(f.phone) ? "phone" : "",
        f.phoneAvailability,
        f.lineType,
        (f.sectors ?? []).length > 0 ? "sectors" : "",
        (f.sizes ?? []).length > 0 ? "sizes" : "",
        (f.revenues ?? []).length > 0 ? "revenues" : "",
    ].filter(Boolean).length;
}

export function hasAnyQueueFilter(f: QueueFilters): boolean {
    return !!(f.search.trim() || f.priority || countAdvancedFilters(f) > 0);
}
