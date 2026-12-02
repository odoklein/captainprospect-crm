// Secondary phone numbers of a queue row (Contact.additionalPhones, and
// Company.customData.additionalPhones). Stored as free JSON, so anything that
// is not a list of non-empty strings is ignored.

/** The distinct, trimmed secondary numbers of `raw`, without the row's main number. */
export function otherPhones(raw: unknown, primary?: string | null): string[] {
    if (!Array.isArray(raw)) return [];
    const main = digitsOf(primary);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const value of raw) {
        if (typeof value !== "string") continue;
        const phone = value.trim();
        const key = digitsOf(phone);
        if (!phone || !key || key === main || seen.has(key)) continue;
        seen.add(key);
        out.push(phone);
    }
    return out;
}

function digitsOf(raw: string | null | undefined): string {
    return (raw ?? "").replace(/\D/g, "");
}
