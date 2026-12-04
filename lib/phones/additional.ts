// Secondary phone numbers (Contact.additionalPhones, Company.customData.additionalPhones).
//
// They are free JSON and must be a list of strings. Imports that updated an
// existing company used to save them as one comma-joined string, which every
// reader ignored: the numbers were invisible to the fiche and to inbound
// matching. Readers go through `readAdditionalPhones`, which accepts both.

import { phoneKey } from "@/lib/exclusions/matching";

/** The non-empty numbers stored in `raw`: a list, or a legacy "a, b; c" string. */
export function readAdditionalPhones(raw: unknown): string[] {
    const values = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,;\n]/) : [];
    return values.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean);
}

/**
 * The numbers of every list, in order, without repeats (same `phoneKey`) and
 * without any number in `exclude` (usually the record's main number).
 */
export function unionPhones(lists: string[][], exclude: Array<string | null | undefined> = []): string[] {
    const seen = new Set(exclude.map((v) => phoneKey(v)).filter((k): k is string => !!k));
    const out: string[] = [];
    for (const list of lists) {
        for (const phone of list) {
            const key = phoneKey(phone) ?? phone;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(phone);
        }
    }
    return out;
}
