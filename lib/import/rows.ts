/**
 * What one line of a prospect file becomes: a company, maybe a person, their
 * numbers, their past calls. Pure, and used both by the import screen (counts,
 * preview, rejected lines) and by the import API, so the two cannot disagree.
 *
 * The rule that matters: a phone number is never dropped. A number with nobody's
 * name next to it belongs to the company; a second number joins the first.
 */

import { phoneKey } from "@/lib/exclusions/matching";
import { unionPhones } from "@/lib/phones/additional";
import { normalizeEmail, normalizePersonName } from "./normalize";

export interface ColumnMapping {
    csvColumn: string;
    /** « company.phone », « contact.Ville » (free field), or "" when unused. */
    targetField: string;
}

export type ImportType = "companies-only" | "companies-contacts";

export interface RowCompany {
    name: string;
    industry?: string;
    country?: string;
    website?: string;
    size?: string;
    phone?: string;
}

export interface RowContact {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    title?: string;
    linkedin?: string;
    additionalPhones: string[];
    custom: Record<string, string>;
}

export interface ReadRow {
    company: RowCompany;
    companyPhones: string[];
    companyCustom: Record<string, string>;
    contact: RowContact | null;
    /** Numbers rewritten because the spreadsheet had eaten their first 0 or +. */
    repairedPhones: number;
}

const COMPANY_FIELDS = ["name", "industry", "country", "website", "size"] as const;
const CONTACT_FIELDS = ["firstName", "lastName", "email", "title", "linkedin"] as const;

/** « n/a », « - », « néant »: the cell is filled but says nothing. */
export function meaningful(value: string | null | undefined): string {
    const v = (value ?? "").replace(/ /g, " ").trim();
    return /^(?:[-–—._/?\s]+|n\/?a|nc|nr|néant|neant|null|none|undefined|#n\/a|#ref!)$/i.test(v) ? "" : v;
}

const FRANCE = /^(?:|fr|fra|france)$/i;

/**
 * Excel reads 0612345678 as a number and keeps 612345678. Nine digits cannot be
 * dialled in France: the 0 goes back. 33612345678 gets its + for the same reason.
 * A file that names another country keeps its digits as they are.
 */
export function tidyPhone(raw: string, country = ""): { phone: string; repaired: boolean } | null {
    const value = meaningful(raw).replace(/^'+/, "").trim();
    const digits = value.replace(/\D/g, "");
    if (digits.length < 4) return null;
    if (/^\d(?:[.,]\d+)?e\+?\d+$/i.test(value)) return null; // « 3,36E+10 »: the digits are gone
    if (FRANCE.test(country.trim()) && value === digits) {
        if (/^[1-9]\d{8}$/.test(digits)) return { phone: `0${digits}`, repaired: true };
        if (/^33[1-9]\d{8}$/.test(digits)) return { phone: `+${digits}`, repaired: true };
    }
    // The same lost 0, in a number typed in pairs: « 4 72 10 20 30 ».
    if (FRANCE.test(country.trim()) && /^[1-9](?:[ .-]\d{2}){4}$/.test(value)) return { phone: `0${value}`, repaired: true };
    return { phone: value, repaired: false };
}

/** « 01 02 03 04 05 ; 06… », « 01… / 06… », or one per line inside the cell. */
export function splitPhones(value: string): string[] {
    return value.split(/[;,|\n]|\s\/\s/).map((p) => p.trim()).filter(Boolean);
}

const CIVILITY = /^(?:m|mr|mrs|ms|mme|mlle|monsieur|madame|dr|me|pr)\.?\s+/i;

/** « Mme Claire DUPONT », « DUPONT Claire » or « Dupont, Claire » to first and last name. */
export function splitFullName(value: string): { firstName?: string; lastName?: string } {
    const clean = value.replace(/\s+/g, " ").trim().replace(CIVILITY, "");
    if (!clean) return {};
    if (clean.includes(",")) {
        const [last, ...first] = clean.split(",").map((p) => p.trim());
        return { firstName: first.join(" ") || undefined, lastName: last || undefined };
    }
    const words = clean.split(" ");
    if (words.length === 1) return { lastName: clean };
    const upper = (w: string) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase();
    const lead = words.findIndex((w) => !upper(w));
    if (lead > 0) return { firstName: words.slice(lead).join(" "), lastName: words.slice(0, lead).join(" ") };
    return { firstName: words[0], lastName: words.slice(1).join(" ") };
}

/** Null when the line has no company name: nothing in the CRM can hold it. */
export function readRow(row: Record<string, string>, mappings: ColumnMapping[], importType: ImportType = "companies-contacts"): ReadRow | null {
    const company: Partial<RowCompany> = {};
    const companyCustom: Record<string, string> = {};
    const contact: Omit<RowContact, "additionalPhones" | "custom"> = {};
    const contactCustom: Record<string, string> = {};
    // Main numbers first, then the « autres numéros » columns, in file order.
    const companyMain: string[] = [];
    const companyMore: string[] = [];
    const contactMain: string[] = [];
    const contactMore: string[] = [];

    for (const { csvColumn, targetField } of mappings) {
        const dot = targetField.indexOf(".");
        if (dot < 0) continue;
        const entity = targetField.slice(0, dot);
        const field = targetField.slice(dot + 1);
        if (entity === "contact" && importType === "companies-only") continue;
        const value = meaningful(row[csvColumn]);
        if (!value) continue;

        if (entity === "company") {
            if (field === "phone") companyMain.push(...splitPhones(value));
            else if (field === "additionalPhones") companyMore.push(...splitPhones(value));
            else if ((COMPANY_FIELDS as readonly string[]).includes(field)) company[field as (typeof COMPANY_FIELDS)[number]] ??= value;
            else companyCustom[field] ??= value;
        } else if (entity === "contact") {
            if (field === "phone") contactMain.push(...splitPhones(value));
            else if (field === "additionalPhones") contactMore.push(...splitPhones(value));
            else if (field === "fullName") {
                const split = splitFullName(value);
                contact.firstName ??= split.firstName;
                contact.lastName ??= split.lastName;
            } else if ((CONTACT_FIELDS as readonly string[]).includes(field)) contact[field as (typeof CONTACT_FIELDS)[number]] ??= value;
            else contactCustom[field] ??= value;
        }
    }

    if (!company.name) return null;

    let repairedPhones = 0;
    const tidy = (values: string[]) =>
        values.flatMap((v) => {
            const t = tidyPhone(v, company.country);
            if (!t) return [];
            if (t.repaired) repairedPhones++;
            return [t.phone];
        });
    const companyNumbers = unionPhones([tidy(companyMain), tidy(companyMore)]);
    const contactNumbers = unionPhones([tidy(contactMain), tidy(contactMore)]);

    const known = Boolean(contact.email || contact.firstName || contact.lastName || contact.linkedin || contact.title);
    if (!known) companyNumbers.push(...unionPhones([contactNumbers], companyNumbers));

    return {
        company: { ...company, name: company.name, ...(companyNumbers[0] ? { phone: companyNumbers[0] } : {}) },
        companyPhones: companyNumbers.slice(1),
        // A free field about nobody is still information about the company.
        companyCustom: known ? companyCustom : { ...contactCustom, ...companyCustom },
        contact: known
            ? { ...contact, ...(contactNumbers[0] ? { phone: contactNumbers[0] } : {}), additionalPhones: contactNumbers.slice(1), custom: contactCustom }
            : null,
        repairedPhones,
    };
}

export interface PersonLike {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    linkedin?: string | null;
    title?: string | null;
    phone?: string | null;
}

/**
 * How a person is recognised inside one company, strongest first. Two people
 * known only by « Directeur » are the same person only if their number is too.
 */
export function personKeys(person: PersonLike): string[] {
    const keys: string[] = [];
    const email = normalizeEmail(person.email);
    const first = normalizePersonName(person.firstName);
    const last = normalizePersonName(person.lastName);
    const linkedin = (person.linkedin ?? "").trim().toLowerCase().replace(/^https?:\/\/(?:[a-z]+\.)?/, "").replace(/[/?#]+$/, "");
    if (email) keys.push(`email:${email}`);
    if (first || last) keys.push(`name:${first}:${last}`);
    if (linkedin) keys.push(`linkedin:${linkedin}`);
    if (keys.length === 0) keys.push(`title:${normalizePersonName(person.title)}:${phoneKey(person.phone) ?? ""}`);
    return keys;
}

// ── Past calls ─────────────────────────────────────────────

export interface ActionColumns {
    statusColumn?: string;
    dateColumn?: string;
    callbackDateColumn?: string;
    noteColumn?: string;
    channelColumn?: string;
}

export interface RawAction {
    status: string;
    date: string;
    callbackDate: string;
    note: string;
    channel: string;
}

export function splitMultiActionCell(raw: string | undefined): string[] {
    const trimmed = raw?.trim();
    if (!trimmed) return [];
    return trimmed.split(/(?:\r?\n|;|\||=>|->|→|»)+/).map((p) => p.trim()).filter(Boolean);
}

/**
 * The past calls of a line. Either one set of columns whose cells may hold
 * several calls (« Absent ; Rappel »), or one set of columns per call.
 */
export function readActions(row: Record<string, string>, columns: ActionColumns | null, groups: ActionColumns[] = []): RawAction[] {
    const cell = (name?: string) => (name ? meaningful(row[name]) : "");
    if (groups.length > 0) {
        // Each call reads its own columns: an empty date on the first call must
        // not pull the second call's date up.
        return groups
            .map((g) => ({
                status: cell(g.statusColumn),
                date: cell(g.dateColumn),
                callbackDate: cell(g.callbackDateColumn),
                note: cell(g.noteColumn),
                channel: cell(g.channelColumn),
            }))
            .filter((a) => a.status);
    }
    if (!columns?.statusColumn) return [];
    const statuses = splitMultiActionCell(row[columns.statusColumn]);
    // One status: its note is one note, however many semicolons it contains.
    const list = (name?: string) => (statuses.length > 1 ? splitMultiActionCell(name ? row[name] : undefined) : [cell(name)].filter(Boolean));
    const dates = list(columns.dateColumn);
    const callbacks = list(columns.callbackDateColumn);
    const notes = list(columns.noteColumn);
    const channels = list(columns.channelColumn);
    return statuses.map((status, i) => ({
        status,
        date: dates[i] ?? dates[0] ?? "",
        callbackDate: callbacks[i] ?? callbacks[0] ?? "",
        note: notes[i] ?? notes[0] ?? "",
        channel: channels[i] ?? channels[0] ?? "",
    }));
}

/** JJ/MM/AAAA, JJ-MM-AA, JJ.MM.AAAA, with an optional hour; else ISO and what JavaScript reads. */
export function parseFileDate(raw: string): Date | undefined {
    const value = raw.trim();
    if (!value) return undefined;
    const fr = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T](\d{1,2})[:h](\d{2})?(?::\d{2})?)?$/);
    if (fr) {
        const [day, month] = [Number(fr[1]), Number(fr[2])];
        const year = Number(fr[3]) < 100 ? 2000 + Number(fr[3]) : Number(fr[3]);
        const d = new Date(year, month - 1, day, Number(fr[4] ?? 0), Number(fr[5] ?? 0));
        // 31/02 rolls over to March: that is not the date in the file.
        return d.getMonth() === month - 1 && d.getDate() === day ? d : undefined;
    }
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d;
}
