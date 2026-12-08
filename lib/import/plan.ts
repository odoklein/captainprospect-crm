/**
 * What an import will give, before anything is written: prospects to call,
 * lines left out and why, companies already known. Same line reader as the
 * import API (./rows), so the number on the button is the number that arrives.
 */

import { domainKey, phoneKey } from "@/lib/exclusions/matching";
import { normalizeCompanyName } from "./normalize";
import { personKeys, readRow, type ColumnMapping, type ReadRow } from "./rows";
import type { ImportTable } from "./table";

export interface PlannedPerson {
    name: string;
    title: string;
    phone: string;
    email: string;
    /** The number dialled is the company's. */
    viaCompany: boolean;
}

export interface PlannedCompany {
    key: string;
    name: string;
    website: string;
    phone: string;
    city: string;
    /** People to call; a company nobody is named at is one prospect by itself. */
    people: PlannedPerson[];
}

export interface RejectedLine {
    /** Index in table.rows. */
    index: number;
    line: number;
    reason: string;
}

export interface ImportPlan {
    companies: PlannedCompany[];
    rejected: RejectedLine[];
    /** Same person twice in the file: merged into one record. */
    mergedLines: number;
    repairedPhones: number;
}

export function rowObject(headers: string[], cells: string[]): Record<string, string> {
    const row: Record<string, string> = {};
    headers.forEach((h, i) => (row[h] = cells[i] ?? ""));
    return row;
}

export const NO_COMPANY = "Nom de société manquant";

export function planImport(table: ImportTable, mappings: ColumnMapping[]): ImportPlan {
    const active = mappings.filter((m) => m.targetField);
    const byKey = new Map<string, PlannedCompany & { seen: Map<string, PlannedPerson> }>();
    const rejected: RejectedLine[] = [];
    let mergedLines = 0;
    let repairedPhones = 0;

    table.rows.forEach((cells, index) => {
        const read: ReadRow | null = readRow(rowObject(table.headers, cells), active);
        if (!read) {
            rejected.push({ index, line: table.lines[index], reason: NO_COMPANY });
            return;
        }
        repairedPhones += read.repairedPhones;
        const key = normalizeCompanyName(read.company.name);
        let company = byKey.get(key);
        const isNew = !company;
        if (!company) {
            company = { key, name: read.company.name, website: "", phone: "", city: "", people: [], seen: new Map() };
            byKey.set(key, company);
        }
        company.website ||= read.company.website ?? "";
        company.phone ||= read.company.phone ?? "";
        company.city ||= read.companyCustom.Ville ?? "";

        const c = read.contact;
        if (!c) {
            if (!isNew) mergedLines++;
            return;
        }
        const keys = personKeys(c);
        const known = keys.map((k) => company.seen.get(k)).find(Boolean);
        if (known) {
            mergedLines++;
            known.phone ||= c.phone ?? "";
            known.email ||= c.email ?? "";
            known.title ||= c.title ?? "";
            return;
        }
        const person: PlannedPerson = {
            name: [c.firstName, c.lastName].filter(Boolean).join(" "),
            title: c.title ?? "",
            phone: c.phone ?? "",
            email: c.email ?? "",
            viaCompany: false,
        };
        for (const k of keys) company.seen.set(k, person);
        company.people.push(person);
    });

    const companies = [...byKey.values()].map(({ seen: _seen, ...company }) => {
        const people = company.people.length > 0 ? company.people : [{ name: "", title: "", phone: "", email: "", viaCompany: false }];
        return {
            ...company,
            // Same fallback as the SDR queue: no direct number, the switchboard is dialled.
            people: people.map((p) => (p.phone || !company.phone ? p : { ...p, phone: company.phone, viaCompany: true })),
        };
    });
    return { companies, rejected, mergedLines, repairedPhones };
}

export interface Reach {
    companies: number;
    prospects: number;
    /** With a number: what the SDRs will be able to dial. */
    callable: number;
    emailOnly: number;
    unreachable: number;
}

export function reachOf(companies: PlannedCompany[]): Reach {
    const reach: Reach = { companies: companies.length, prospects: 0, callable: 0, emailOnly: 0, unreachable: 0 };
    for (const c of companies) {
        for (const p of c.people) {
            reach.prospects++;
            if (p.phone) reach.callable++;
            else if (p.email) reach.emailOnly++;
            else reach.unreachable++;
        }
    }
    return reach;
}

// ── Companies the CRM already knows ────────────────────────

export interface KnownCompany {
    /** Where it already is. */
    listName: string | null;
    /** In the list being filled (false: elsewhere in the mission). */
    sameList: boolean;
    worked: boolean;
}

export interface KnownCompanies {
    existing: Map<string, KnownCompany>;
    /** Already gave this client a meeting: never imported again. */
    booked: Set<string>;
}

export type DuplicateChoice = "skip" | "smart_merge" | "overwrite";

/** The companies that will really enter (or stay in) the list with these choices. */
export function companiesKept(plan: ImportPlan, known: KnownCompanies | null, choice: DuplicateChoice, skipWorked: boolean): PlannedCompany[] {
    if (!known) return plan.companies;
    return plan.companies.filter((c) => {
        if (known.booked.has(c.key)) return false;
        const match = known.existing.get(c.key);
        if (!match) return true;
        if (choice === "skip") return false;
        return !(skipWorked && match.worked);
    });
}

/**
 * « BÉRANGER SARL » and « Beranger » are one company only when something else
 * says so: the same website or the same number. On the name alone, two distinct
 * « Martin » would be merged and one prospect lost.
 */
export function sameCompany(
    a: { website?: string | null; phone?: string | null },
    b: { website?: string | null; phone?: string | null },
): boolean {
    const site = domainKey(a.website);
    if (site && site === domainKey(b.website)) return true;
    const phone = phoneKey(a.phone);
    return Boolean(phone && phone === phoneKey(b.phone));
}
