// Secondary phone numbers of a queue row (Contact.additionalPhones, and
// Company.customData.additionalPhones). Stored as free JSON: a list of strings,
// or the legacy comma-joined string some imports wrote (see lib/phones/additional).

import { readAdditionalPhones } from "@/lib/phones/additional";

/** The distinct, trimmed secondary numbers of `raw`, without the row's main number. */
export function otherPhones(raw: unknown, primary?: string | null): string[] {
    const main = digitsOf(primary);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const phone of readAdditionalPhones(raw)) {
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
