// What changed on a contact, for its « Modifications » history (AuditEvent rows,
// entityType "Contact"). Only the fields a person edits from the fiche.

import { readAdditionalPhones } from "@/lib/phones/additional";

type ContactFields = {
    firstName: string | null;
    lastName: string | null;
    title: string | null;
    email: string | null;
    phone: string | null;
    linkedin: string | null;
    additionalPhones: unknown;
    additionalEmails: unknown;
};

export const CONTACT_FIELD_LABELS: Record<keyof ContactFields, string> = {
    firstName: "prénom",
    lastName: "nom",
    title: "fonction",
    email: "email",
    phone: "numéro principal",
    linkedin: "LinkedIn",
    additionalPhones: "autres numéros",
    additionalEmails: "autres emails",
};

const FIELDS = Object.keys(CONTACT_FIELD_LABELS) as (keyof ContactFields)[];

function normalized(field: keyof ContactFields, value: unknown): string | string[] | null {
    if (field === "additionalPhones" || field === "additionalEmails") return readAdditionalPhones(value);
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The changed fields with their old and new values, and a French one-liner; null when nothing changed. */
export function contactChanges(before: ContactFields, after: ContactFields) {
    const was: Record<string, unknown> = {};
    const now: Record<string, unknown> = {};
    const labels: string[] = [];
    for (const field of FIELDS) {
        const a = normalized(field, before[field]);
        const b = normalized(field, after[field]);
        if (JSON.stringify(a) === JSON.stringify(b)) continue;
        was[field] = a;
        now[field] = b;
        labels.push(CONTACT_FIELD_LABELS[field]);
    }
    if (labels.length === 0) return null;
    const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} et ${labels[labels.length - 1]}`;
    return { summary: `Modifié : ${list}`, before: was, after: now };
}
