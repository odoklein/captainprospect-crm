// "Who am I calling?" — every number of a fiche, labelled and ordered for dialling.
//
// A fiche can carry the contact's own numbers, the numbers of their colleagues in
// the same company, and company numbers that belong to nobody in particular (the
// switchboard, a list of mobiles imported on the company). Shown as a flat list of
// "Autre n°", an SDR facing seven mobiles and seven contacts cannot tell whose
// line they are about to ring. Pure: no React, no database.

import { displayPhone } from "./display";

export interface PhoneOwner {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    additionalPhones?: string[] | null;
}

export interface LabelledPhone {
    number: string;
    /** Last digits, to compare numbers written differently. */
    key: string;
    kind: "mobile" | "landline";
    /** "Mobile", "Fixe" or "Standard" — the dt of the fiche row. */
    label: string;
    /** Whose line it is: "Ce contact", "Marie Durand", "Société". */
    note: string;
    owner: "contact" | "colleague" | "company";
    /** Whom the number belongs to (a colleague's id when it is theirs); null for a company line. */
    ownerContactId: string | null;
    ownerName: string | null;
}

export function phoneKeyOf(raw: string | null | undefined): string {
    const digits = (raw ?? "").replace(/\D/g, "");
    return digits.length >= 9 ? digits.slice(-9) : digits;
}

function fullName(c: Pick<PhoneOwner, "firstName" | "lastName">): string | null {
    return [c.firstName, c.lastName].filter((part) => part && part.trim()).join(" ").trim() || null;
}

/**
 * Lower = dialled first. A person's mobile beats a switchboard: a standard that
 * puts the SDR on hold is the usual reason a fiche "does not count".
 */
function rank(p: LabelledPhone, isStandard: boolean): number {
    if (p.owner === "contact") return p.kind === "mobile" ? 0 : 1;
    if (p.owner === "colleague") return p.kind === "mobile" ? 2 : 4;
    if (isStandard && p.kind === "landline") return 6;
    return p.kind === "mobile" ? 3 : 5;
}

export function labelPhones(input: {
    contact: PhoneOwner | null;
    company: { phone?: string | null; additionalPhones?: string[] | null } | null;
    /** The other contacts of the same company. */
    siblings: PhoneOwner[];
}): LabelledPhone[] {
    const seen = new Set<string>();
    const found: Array<{ phone: LabelledPhone; order: number; standard: boolean }> = [];

    const add = (
        raw: string | null | undefined,
        owner: LabelledPhone["owner"],
        who: { id: string | null; name: string | null },
        standard = false,
    ) => {
        const number = (raw ?? "").trim();
        const key = phoneKeyOf(number);
        if (!number || key.length < 6 || seen.has(key)) return;
        seen.add(key);
        const kind = displayPhone(number)?.mobile ? "mobile" : "landline";
        const label = standard && kind === "landline" ? "Standard" : kind === "mobile" ? "Mobile" : "Fixe";
        const note = owner === "contact" ? "Ce contact" : owner === "colleague" ? who.name ?? "Autre contact" : "Société";
        found.push({
            phone: { number, key, kind, label, note, owner, ownerContactId: who.id, ownerName: who.name },
            order: found.length,
            standard,
        });
    };

    // Attribution is first-come: this contact, then their colleagues, then the company,
    // so a company-level list never steals a number that is a person's.
    if (input.contact) {
        const me = { id: input.contact.id, name: fullName(input.contact) };
        add(input.contact.phone, "contact", me);
        for (const extra of input.contact.additionalPhones ?? []) add(extra, "contact", me);
    }
    for (const sibling of input.siblings) {
        const who = { id: sibling.id, name: fullName(sibling) };
        add(sibling.phone, "colleague", who);
        for (const extra of sibling.additionalPhones ?? []) add(extra, "colleague", who);
    }
    const nobody = { id: null, name: null };
    add(input.company?.phone, "company", nobody, true);
    for (const extra of input.company?.additionalPhones ?? []) add(extra, "company", nobody);

    return found
        .sort((a, b) => rank(a.phone, a.standard) - rank(b.phone, b.standard) || a.order - b.order)
        .map((entry) => entry.phone);
}

/** One line for the call strip when the number about to be dialled is the switchboard. */
export function standardHint(dialled: LabelledPhone | undefined, all: LabelledPhone[]): string | null {
    if (!dialled || dialled.label !== "Standard") return null;
    const mobiles = all.filter((p) => p.kind === "mobile" && p.key !== dialled.key).length;
    if (mobiles === 0) return null;
    return mobiles === 1 ? "1 mobile à essayer si le standard met en attente" : `${mobiles} mobiles à essayer si le standard met en attente`;
}
