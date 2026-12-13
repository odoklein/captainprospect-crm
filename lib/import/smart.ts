/**
 * The second reading of a file, by a small model. The rules (columns.ts) answer
 * at once; the model then reads titles and values together and says what it
 * would change.
 *
 * Nothing it says is taken as is: a target must exist, the values must agree
 * with it, a phone number the rules kept is never dropped, and the company name
 * the rules found is not lost to a weaker column.
 *
 * Pure: the screen builds the brief and merges the answer, the server only asks.
 */

import { isSingleField, isStandardField } from "./columns";
import type { ActionColumns, ColumnMapping } from "./rows";

/** One column as the model sees it: its title, a few values, how full it is, how varied. */
export interface ColumnBrief {
    h: string;
    v: string[];
    /** Filled cells in the sample. */
    n: number;
    /** Distinct values in the sample (stops counting at 50). */
    d: number;
}

export const BRIEF_ROWS = 300;
export const BRIEF_MAX_COLUMNS = 160;
const DATE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|^\d{4}-\d{2}-\d{2}/;

/**
 * What leaves the CRM is the shape, not the person: an email keeps its domain,
 * a number its first four digits.
 */
export function maskValue(value: string): string {
    const v = value.replace(/\s+/g, " ").trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `…@${v.slice(v.indexOf("@") + 1)}`.slice(0, 48);
    if (/^\+?[\d\s().\-/]+$/.test(v) && !DATE.test(v) && v.replace(/\D/g, "").length >= 8) {
        let seen = 0;
        return v.replace(/\d/g, (digit) => (++seen > 4 ? "x" : digit)).slice(0, 48);
    }
    return v.length > 48 ? `${v.slice(0, 47)}…` : v;
}

export function briefColumns(headers: string[], rows: string[][]): ColumnBrief[] {
    const sample = rows.slice(0, BRIEF_ROWS);
    return headers.slice(0, BRIEF_MAX_COLUMNS).map((header, i) => {
        const v: string[] = [];
        const distinct = new Set<string>();
        let n = 0;
        for (const row of sample) {
            const cell = (row[i] ?? "").trim();
            if (!cell) continue;
            n++;
            if (distinct.size < 50) distinct.add(cell.toLowerCase());
            if (v.length >= 4) continue;
            const masked = maskValue(cell);
            if (!v.includes(masked)) v.push(masked);
        }
        return { h: header.slice(0, 80), v, n, d: distinct.size };
    });
}

// ── Columns of a prospect file ─────────────────────────────

export interface SmartColumnsAnswer {
    /** Column index to a field, « custom:company:Ville », « skip » or « history ». */
    columns: Record<string, unknown>;
    /** Column indexes of the past calls, when the file is a follow-up sheet. */
    history?: Record<string, unknown> | null;
}

const HISTORY = "history";

function cleanLabel(raw: string): string {
    const label = raw.replace(/[^\p{L}\p{N} '’()/%€&+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
    // « name » would land on the real field: a free field starts with a capital.
    return label ? label[0].toUpperCase() + label.slice(1) : "";
}

/** A field address, "" to leave the column out, « history », or null when the answer says nothing usable. */
function readTarget(code: unknown, header: string): string | null {
    if (typeof code !== "string") return null;
    const c = code.trim();
    if (c === "skip") return "";
    if (c === HISTORY) return HISTORY;
    if (isStandardField(c)) return c;
    const custom = c.match(/^custom:(company|contact):(.*)$/i);
    if (!custom) return null;
    const label = cleanLabel(custom[2]) || cleanLabel(header);
    return label ? `${custom[1].toLowerCase()}.${label}` : null;
}

const SITE = /^(https?:\/\/|www\.)\S+$|^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;
const TEXT_ONLY = new Set(["company.name", "contact.firstName", "contact.lastName", "contact.fullName", "contact.title", "company.industry"]);

/** Do the values agree with what the model says the column is? */
function fits(target: string, values: string[]): boolean {
    const share = (test: (v: string) => boolean) => values.filter(test).length / values.length;
    const isPhone = (v: string) => !v.includes("@") && !DATE.test(v) && v.replace(/\D/g, "").length >= 6;
    if (target === "contact.email") return share((v) => v.includes("@")) >= 0.5;
    if (/phone/i.test(target) && isStandardField(target)) return share(isPhone) >= 0.5;
    if (target === "contact.linkedin") return share((v) => /linkedin\./i.test(v)) >= 0.5;
    if (target === "company.website") return share((v) => SITE.test(v) && !/linkedin\.|google\.|facebook\.|instagram\./i.test(v)) >= 0.5;
    if (TEXT_ONLY.has(target)) return share((v) => v.includes("@")) < 0.5 && share((v) => /^\+?[\d\s().\-/]{8,}$/.test(v)) < 0.5 && share((v) => /^https?:\/\//i.test(v)) < 0.5;
    return true;
}

/** The rules' proposal, corrected by the model where its answer holds up. */
export function mergeSmartColumns(headers: string[], rows: string[][], rules: ColumnMapping[], answer: SmartColumnsAnswer): ColumnMapping[] {
    const sample = rows.slice(0, BRIEF_ROWS);
    const values = headers.map((_, i) => sample.map((r) => (r[i] ?? "").trim()).filter(Boolean));
    const filled = values.map((v) => v.length);
    const ruled = rules.map((m) => m.targetField);
    const out = [...ruled];

    headers.forEach((header, i) => {
        const read = readTarget(answer.columns?.[String(i)], header);
        // No answer, or nothing to judge it on: the rules stand.
        if (read === null || filled[i] === 0) return;
        if (read === HISTORY) {
            if (!isStandardField(ruled[i])) out[i] = "";
            return;
        }
        if (read && !fits(read, values[i])) return;
        // A number the rules kept is never dropped: numbers are what the team calls.
        if (!read && /phone/i.test(ruled[i])) return;
        out[i] = read;
    });

    // One column per single-value field: the fullest, then the rules' own.
    for (const field of new Set(out.filter((t) => t && isSingleField(t)))) {
        const holders = out.flatMap((t, i) => (t === field ? [i] : []));
        if (holders.length < 2) continue;
        const keep = [...holders].sort((a, b) => filled[b] - filled[a] || Number(ruled[b] === field) - Number(ruled[a] === field) || a - b)[0];
        for (const i of holders) if (i !== keep) out[i] = "";
    }

    // The company name the rules found stays, unless the model's column is as good.
    const named = out.indexOf("company.name");
    const ruledName = ruled.indexOf("company.name");
    if (ruledName >= 0 && named !== ruledName) {
        const varied = (i: number) => new Set(values[i].map((v) => v.toLowerCase())).size;
        const weak = named < 0 || filled[named] * 2 < filled[ruledName] || (varied(named) <= 1 && varied(ruledName) > 1);
        if (weak) {
            if (named >= 0) out[named] = ruled[named] && ruled[named] !== "company.name" && !(isSingleField(ruled[named]) && out.includes(ruled[named])) ? ruled[named] : "";
            out[ruledName] = "company.name";
        }
    }

    // Numbers: one main number per side, the others follow it.
    for (const side of ["contact", "company"]) {
        const main = `${side}.phone`;
        const holders = out.flatMap((t, i) => (t === main || t === `${side}.additionalPhones` ? [i] : []));
        if (holders.length === 0) continue;
        const mains = holders.filter((i) => out[i] === main);
        const first = mains.find((i) => ruled[i] === main) ?? mains[0] ?? [...holders].sort((a, b) => filled[b] - filled[a] || a - b)[0];
        for (const i of holders) out[i] = i === first ? main : `${side}.additionalPhones`;
    }

    return rules.map((m, i) => ({ csvColumn: m.csvColumn, targetField: out[i] }));
}

export function countChanges(before: ColumnMapping[], after: ColumnMapping[]): number {
    return after.filter((m, i) => m.targetField !== before[i]?.targetField).length;
}

/** The past-call columns the model saw, when the rules found none. */
export function readSmartHistory(headers: string[], rows: string[][], mappings: ColumnMapping[], answer: SmartColumnsAnswer): ActionColumns | null {
    const history = answer.history;
    if (!history || typeof history !== "object") return null;
    const taken = new Set(mappings.filter((m) => m.targetField).map((m) => m.csvColumn));
    const at = (index: unknown) => {
        if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= headers.length || taken.has(headers[index])) return "";
        taken.add(headers[index]);
        return headers[index];
    };
    const statusColumn = at(history.status);
    if (!statusColumn) return null;
    // A status column says few things, many times.
    const index = headers.indexOf(statusColumn);
    const said = new Set(rows.slice(0, BRIEF_ROWS).map((r) => (r[index] ?? "").trim().toLowerCase()).filter(Boolean));
    if (said.size === 0 || said.size > 40) return null;
    return {
        statusColumn,
        dateColumn: at(history.date),
        callbackDateColumn: at(history.callback),
        noteColumn: at(history.note),
        channelColumn: at(history.channel),
    };
}

// ── Words of past calls ────────────────────────────────────

export const RESULT_WORDS_MAX = 60;
/** The model's way of saying « this is not a call »: the import leaves the word out. */
export const SMART_NOT_A_CALL = "none";

/** Folded word to CRM result, for the words the model was sure about. */
export function readSmartResults(words: string[], answer: Record<string, unknown> | null | undefined, allowed: ReadonlySet<string>): Record<string, string> {
    const out: Record<string, string> = {};
    words.forEach((word, i) => {
        const code = answer?.[String(i)];
        if (typeof code === "string" && (allowed.has(code) || code === SMART_NOT_A_CALL)) out[word.trim().toLowerCase()] = code;
    });
    return out;
}

// ── Columns of a small file: meetings, companies not to call ──

export type PickForm = "rdv-manager" | "rdv-sdr" | "exclusions";

/** What each kind of file is, in the words given to the model. */
export const PICK_FILES: Record<PickForm, string> = {
    "rdv-manager": "a file of sales meetings (rendez-vous)",
    "rdv-sdr": "a file of sales meetings (rendez-vous)",
    exclusions: "a list of companies that must not be called (a client's blacklist: its customers, partners, competitors)",
};

const RDV_MEANINGS = {
    dateColumn: "date (and hour) of the meeting itself; not the day it was booked, not a call date, not a creation date",
    statusColumn: "status of the meeting (planifié, réalisé, absent / no-show, annulé, reporté)",
    companyNameColumn: "name of the prospect company (raison sociale); not the campaign, not the client",
    contactEmailColumn: "email of the person met",
    firstNameColumn: "first name of the person met",
    lastNameColumn: "last name of the person met",
    functionColumn: "job title of the person met",
    mobileColumn: "phone number of the person met",
    meetingJoinUrlColumn: "video link of the meeting (Meet, Teams, Zoom)",
    meetingAddressColumn: "street address of an in-person meeting",
    meetingPhoneColumn: "number to call for a phone meeting",
    campaignColumn: "name of the campaign or mission",
    meetingTypeColumn: "kind of meeting: visio, physique (in person) or téléphonique",
    meetingCategoryColumn: "category of meeting: exploratoire or besoin",
    noteColumn: "free notes or comment about the meeting",
    companyName: "name of the company not to call (raison sociale); not a person, not the reason",
    website: "the company's own site or domain; not a LinkedIn or social link, not an email",
    phone: "a phone number of the company",
} as const;

export type PickKey = keyof typeof RDV_MEANINGS;

const field = (key: PickKey, means: string = RDV_MEANINGS[key]) => ({ key, means });

/** The fields of each meetings import, with what each one means. Only these can be asked for. */
export const PICK_FIELDS: Record<PickForm, readonly { key: PickKey; means: string }[]> = {
    "rdv-manager": [
        field("dateColumn"),
        field("contactEmailColumn"),
        field("companyNameColumn"),
        field("meetingTypeColumn"),
        field("meetingCategoryColumn"),
        field("noteColumn"),
        field("meetingAddressColumn"),
        field("meetingJoinUrlColumn"),
        field("meetingPhoneColumn"),
    ],
    "rdv-sdr": [
        field("dateColumn"),
        field("statusColumn"),
        field("companyNameColumn"),
        field("contactEmailColumn"),
        field("firstNameColumn"),
        field("lastNameColumn"),
        field("functionColumn"),
        field("mobileColumn"),
        field("meetingJoinUrlColumn", "video link of the meeting, or the place where it is held"),
        field("campaignColumn"),
        field("meetingTypeColumn"),
        field("meetingCategoryColumn"),
        field("noteColumn"),
    ],
    exclusions: [field("companyName"), field("website"), field("phone")],
};

/** Field to column title, from the model's field-to-index answer. */
export function readSmartPick(form: PickForm, headers: string[], answer: Record<string, unknown> | null | undefined): Partial<Record<PickKey, string>> {
    const out: Partial<Record<PickKey, string>> = {};
    for (const { key } of PICK_FIELDS[form]) {
        const index = answer?.[key];
        if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < headers.length) out[key] = headers[index];
    }
    return out;
}

/**
 * The model's picks laid over the first guess. A field the person set by hand
 * stays; the date is never emptied; the file keeps a way to find the prospect.
 */
export function applySmartPick<M extends Partial<Record<PickKey, string>>>(form: PickForm, current: M, picked: Partial<Record<PickKey, string>>, touched: ReadonlySet<string>): M {
    const next: Partial<Record<PickKey, string>> = { ...current };
    for (const { key } of PICK_FIELDS[form]) {
        if (touched.has(key)) continue;
        if (picked[key]) next[key] = picked[key];
        else if (key !== "dateColumn") delete next[key];
    }
    if (!next.contactEmailColumn && !next.companyNameColumn) {
        if (current.contactEmailColumn) next.contactEmailColumn = current.contactEmailColumn;
        if (current.companyNameColumn) next.companyNameColumn = current.companyNameColumn;
    }
    return next as M;
}
