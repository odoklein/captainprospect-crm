// ============================================
// COMPANY EXTRA FIELDS — email, city and LinkedIn of a company.
//
// The Company table has no column for them, so the CRM keeps them in
// `customData` under reserved keys (companyEmail, companyCity, companyLinkedin).
// When the CRM has not written one yet, an imported column with a usual name
// (« Ville », « Email société », « LinkedIn entreprise »…) is read instead.
//
// Pure: safe in client components and API routes.
// ============================================

export type CompanyExtraField = "email" | "city" | "linkedin";

export const COMPANY_EXTRA_KEYS: Readonly<Record<CompanyExtraField, string>> = {
    email: "companyEmail",
    city: "companyCity",
    linkedin: "companyLinkedin",
};

/** Imported header names read as the field, normalized (lower case, no accents, single spaces). */
const IMPORTED_ALIASES: Readonly<Record<CompanyExtraField, readonly string[]>> = {
    email: ["email societe", "email entreprise", "mail societe", "mail entreprise", "company email", "email company", "email standard", "email generique", "generic email"],
    city: ["ville", "city", "commune", "localite", "ville societe", "ville entreprise", "company city"],
    linkedin: ["linkedin societe", "linkedin entreprise", "company linkedin", "linkedin company", "page linkedin", "linkedin page", "company linkedin url"],
};

function normalizeKey(key: string): string {
    return key
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/[_\-.]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

function asRecord(data: unknown): Record<string, unknown> {
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
}

/** The customData key that holds this field for this company, if any. */
function sourceKey(customData: unknown, field: CompanyExtraField): string | null {
    const data = asRecord(customData);
    const own = COMPANY_EXTRA_KEYS[field];
    if (own in data) return own;
    const aliases = IMPORTED_ALIASES[field];
    return Object.keys(data).find((k) => aliases.includes(normalizeKey(k)) && typeof data[k] === "string" && (data[k] as string).trim()) ?? null;
}

export function companyExtra(customData: unknown, field: CompanyExtraField): string | null {
    const key = sourceKey(customData, field);
    if (!key) return null;
    const v = asRecord(customData)[key];
    return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Keys of customData already shown as email, city or LinkedIn: hide them from « infos supplémentaires ». */
export function companyExtraKeys(customData: unknown): Set<string> {
    const keys = new Set<string>(Object.values(COMPANY_EXTRA_KEYS));
    for (const field of Object.keys(COMPANY_EXTRA_KEYS) as CompanyExtraField[]) {
        const k = sourceKey(customData, field);
        if (k) keys.add(k);
    }
    return keys;
}

/**
 * customData after an edit of the extra fields. A field left undefined keeps its value;
 * null or "" clears it (the imported column it was read from is cleared too, so it does not come back).
 */
export function withCompanyExtras(customData: unknown, patch: Partial<Record<CompanyExtraField, string | null | undefined>>): Record<string, unknown> {
    const next = { ...asRecord(customData) };
    for (const field of Object.keys(patch) as CompanyExtraField[]) {
        const value = patch[field];
        if (value === undefined) continue;
        const imported = sourceKey(next, field);
        if (imported && imported !== COMPANY_EXTRA_KEYS[field]) delete next[imported];
        const clean = typeof value === "string" ? value.trim() : "";
        if (clean) next[COMPANY_EXTRA_KEYS[field]] = clean;
        else delete next[COMPANY_EXTRA_KEYS[field]];
    }
    return next;
}
