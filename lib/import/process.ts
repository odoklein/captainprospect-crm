/**
 * Writes one batch of file lines into a list: companies, people, past calls.
 *
 * A file goes through in batches (and big files in several requests), so a
 * company met on line 900 can come back on line 1 400. Rows created since
 * `startedAt` belong to this very import: they are completed like any line of
 * the same file, never treated as « already in the CRM ».
 */

import type { ActionResult, Channel, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { calculateContactCompleteness } from "@/lib/scoring";
import { defaultCallbackDate } from "@/lib/utils/parseDateFromNote";
import { readAdditionalPhones, unionPhones } from "@/lib/phones/additional";
import {
    findClientBookedCompanyNames,
    normalizeCompanyName,
    resolveCompanyMatches,
    type CompanyHint,
    type CompanyMatch,
    type DuplicateScope,
    type DuplicateStrategy,
} from "./dedup";
import { NO_COMPANY } from "./plan";
import { parseFileDate, personKeys, readActions, readRow, type ActionColumns, type ColumnMapping, type ImportType, type ReadRow } from "./rows";

const CALLBACK_RESULTS = new Set<string>(["CALLBACK_REQUESTED", "RELANCE", "RAPPEL"]);

export interface HistoryOptions {
    columns: ActionColumns | null;
    /** One set of columns per call; empty when one set holds them all. */
    groups: ActionColumns[];
    statuses: { csvValue: string; actionResult: string }[];
    channels: { csvValue: string; channel: Channel }[];
    sdrId: string;
}

export interface BatchOptions {
    listId: string;
    missionId: string;
    mappings: ColumnMapping[];
    importType: ImportType;
    strategy: DuplicateStrategy;
    scope: DuplicateScope;
    /** Leave out companies somebody already worked before this import. */
    skipWorked: boolean;
    startedAt: Date;
    history: HistoryOptions | null;
}

export interface BatchResult {
    companiesCreated: number;
    companiesUpdated: number;
    companiesSkipped: number;
    companiesSkippedBooked: number;
    contactsCreated: number;
    contactsUpdated: number;
    contactsSkipped: number;
    actionsCreated: number;
    errors: string[];
}

interface Line extends ReadRow {
    key: string;
    row: Record<string, string>;
}

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Values for a record that exists: « compléter » fills the blanks, « remplacer » takes the file's. */
function patchOf(current: Record<string, unknown>, incoming: Record<string, string | undefined>, overwrite: boolean): Record<string, string> {
    const patch: Record<string, string> = {};
    for (const [field, value] of Object.entries(incoming)) {
        if (value && current[field] !== value && (overwrite || !current[field])) patch[field] = value;
    }
    return patch;
}

/** The main number and the others, after a file brought `incoming` for a record that may have some. */
function mergePhones(current: { phone: string | null; more: string[] }, incoming: string[], overwrite: boolean) {
    const phone = (overwrite ? incoming[0] : current.phone) ?? incoming[0] ?? current.phone ?? null;
    const more = unionPhones([current.more, incoming], [phone]);
    return { phone, more, changed: phone !== current.phone || more.length !== current.more.length };
}

/** A few writes at a time: a thousand at once exhausts the connection pool. */
async function inParallel<T>(items: T[], run: (item: T) => Promise<unknown>, size = 10) {
    for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run));
}

export async function processBatch(rows: { line: number; row: Record<string, string> }[], options: BatchOptions): Promise<BatchResult> {
    const { listId, missionId, mappings, importType, strategy, scope, skipWorked, startedAt } = options;
    const result: BatchResult = {
        companiesCreated: 0, companiesUpdated: 0, companiesSkipped: 0, companiesSkippedBooked: 0,
        contactsCreated: 0, contactsUpdated: 0, contactsSkipped: 0, actionsCreated: 0, errors: [],
    };

    const lines: Line[] = [];
    for (const { line, row } of rows) {
        const read = readRow(row, mappings, importType);
        if (!read) result.errors.push(`Ligne ${line} : ${NO_COMPANY}`);
        else lines.push({ ...read, key: normalizeCompanyName(read.company.name), row });
    }
    if (lines.length === 0) return result;

    // ── One company per name, completed by each of its lines
    const companies = new Map<string, { data: ReadRow["company"]; phones: string[]; custom: Record<string, string> }>();
    for (const l of lines) {
        const numbers = [l.company.phone, ...l.companyPhones].filter((p): p is string => Boolean(p));
        const seen = companies.get(l.key);
        if (!seen) {
            companies.set(l.key, { data: { ...l.company }, phones: numbers, custom: { ...l.companyCustom } });
            continue;
        }
        seen.data = { ...l.company, ...seen.data };
        seen.custom = { ...l.companyCustom, ...seen.custom };
        seen.phones = unionPhones([seen.phones, numbers]);
    }

    const names = [...companies.keys()];
    const hints = new Map<string, CompanyHint>(names.map((n) => [n, { website: companies.get(n)!.data.website, phone: companies.get(n)!.phones[0] }]));
    const matches = await resolveCompanyMatches({ listId, missionId, scope, normalizedNames: names, hints });
    const isOwn = (m?: CompanyMatch) => Boolean(m && !m.crossList && m.createdAt >= startedAt);

    // A company that already gave this client a meeting never comes back through a new file.
    const booked = await findClientBookedCompanyNames({
        missionId,
        normalizedNames: names.filter((n) => !matches.get(n) || matches.get(n)!.crossList),
    });
    result.companiesSkippedBooked = booked.size;

    const kept = new Set<string>();
    for (const name of names) {
        if (booked.has(name)) continue;
        const match = matches.get(name);
        const leftAlone = match && !isOwn(match) && (strategy === "skip" || (skipWorked && match.hasActions));
        if (leftAlone) result.companiesSkipped++;
        else kept.add(name);
    }

    // ── Companies: new rows (linked to their twin of another list), or the existing row completed
    const companyIds = new Map<string, string>();
    const toCreate: Prisma.CompanyCreateManyInput[] = [];
    const toUpdate: { id: string; data: Prisma.CompanyUpdateInput }[] = [];
    for (const name of kept) {
        const { data, phones, custom } = companies.get(name)!;
        const match = matches.get(name);
        if (match && !match.crossList) {
            companyIds.set(name, match.id);
            const overwrite = strategy === "overwrite" && !isOwn(match);
            const before = asRecord(match.customData);
            const merged = mergePhones({ phone: match.phone, more: readAdditionalPhones(before.additionalPhones) }, phones, overwrite);
            const patch: Prisma.CompanyUpdateInput = patchOf(
                { ...match },
                { industry: data.industry, country: data.country, website: data.website, size: data.size },
                overwrite,
            );
            const customPatch = patchOf(before, custom, overwrite);
            if (merged.changed) patch.phone = merged.phone;
            if (Object.keys(customPatch).length > 0 || merged.changed) {
                patch.customData = { ...before, ...customPatch, ...(merged.more.length ? { additionalPhones: merged.more } : {}) } as Prisma.InputJsonObject;
            }
            if (Object.keys(patch).length > 0) toUpdate.push({ id: match.id, data: patch });
            continue;
        }
        // Known elsewhere in the mission: what we already know there fills the blanks of the new row.
        const known = match && strategy === "smart_merge" ? match : null;
        const numbers = unionPhones([phones, known?.phone ? [known.phone] : []]);
        const customData = { ...custom, ...(numbers.length > 1 ? { additionalPhones: numbers.slice(1) } : {}) };
        toCreate.push({
            listId,
            name: data.name,
            industry: data.industry || known?.industry || null,
            country: data.country || known?.country || null,
            website: data.website || known?.website || null,
            size: data.size || known?.size || null,
            phone: numbers[0] ?? null,
            ...(match ? { linkedFromId: match.id } : {}),
            ...(Object.keys(customData).length > 0 ? { customData } : {}),
        });
    }
    if (toCreate.length > 0) {
        const created = await prisma.company.createManyAndReturn({ data: toCreate, select: { id: true, name: true } });
        for (const c of created) companyIds.set(normalizeCompanyName(c.name), c.id);
        result.companiesCreated = created.length;
    }
    await inParallel(toUpdate, (u) => prisma.company.update({ where: { id: u.id }, data: u.data }));
    result.companiesUpdated = toUpdate.filter((u) => ![...matches.values()].some((m) => m.id === u.id && isOwn(m))).length;

    // ── People
    const ids = [...companyIds.values()];
    const existing = await prisma.contact.findMany({
        where: { companyId: { in: ids } },
        select: {
            id: true, companyId: true, email: true, firstName: true, lastName: true, phone: true,
            title: true, linkedin: true, additionalPhones: true, customData: true, createdAt: true,
        },
    });
    type Person = Omit<(typeof existing)[number], "id" | "createdAt"> & { id: string | null; own: boolean; dirty: boolean };
    const people = new Map<string, Person>();
    const remember = (p: Person) => {
        for (const key of personKeys(p)) if (!people.has(`${p.companyId}|${key}`)) people.set(`${p.companyId}|${key}`, p);
    };
    for (const { createdAt, ...c } of existing) remember({ ...c, own: createdAt >= startedAt, dirty: false });

    const added: Person[] = [];
    const personOfLine = new Map<Line, Person>();
    for (const l of lines) {
        const companyId = companyIds.get(l.key);
        if (!companyId || !l.contact) continue;
        const { additionalPhones, custom, phone, ...fields } = l.contact;
        const numbers = [phone, ...additionalPhones].filter((p): p is string => Boolean(p));
        const known = personKeys({ ...fields, phone }).map((k) => people.get(`${companyId}|${k}`)).find(Boolean);
        if (!known) {
            const person: Person = {
                id: null, companyId, own: true, dirty: false,
                firstName: fields.firstName ?? null, lastName: fields.lastName ?? null, email: fields.email ?? null,
                title: fields.title ?? null, linkedin: fields.linkedin ?? null, phone: numbers[0] ?? null,
                additionalPhones: numbers.slice(1), customData: custom,
            };
            added.push(person);
            remember(person);
            personOfLine.set(l, person);
            continue;
        }
        personOfLine.set(l, known);
        const overwrite = strategy === "overwrite" && !known.own;
        const patch = patchOf({ ...known }, fields, overwrite);
        const customPatch = patchOf(asRecord(known.customData), custom, overwrite);
        const merged = mergePhones({ phone: known.phone, more: readAdditionalPhones(known.additionalPhones) }, numbers, overwrite);
        if (Object.keys(patch).length === 0 && Object.keys(customPatch).length === 0 && !merged.changed) continue;
        Object.assign(known, patch, { phone: merged.phone, additionalPhones: merged.more, customData: { ...asRecord(known.customData), ...customPatch }, dirty: true });
        remember(known);
    }

    const contactData = (p: Person) => ({
        firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone, title: p.title, linkedin: p.linkedin,
        status: calculateContactCompleteness(p),
        ...(readAdditionalPhones(p.additionalPhones).length > 0 ? { additionalPhones: readAdditionalPhones(p.additionalPhones) } : {}),
        ...(Object.keys(asRecord(p.customData)).length > 0 ? { customData: asRecord(p.customData) as Prisma.InputJsonObject } : {}),
    });
    if (added.length > 0) {
        const created = await prisma.contact.createManyAndReturn({
            data: added.map((p) => ({ companyId: p.companyId, ...contactData(p) })),
            select: { id: true, companyId: true, firstName: true, lastName: true, email: true, linkedin: true, title: true, phone: true },
        });
        for (const c of created) {
            const person = people.get(`${c.companyId}|${personKeys(c)[0]}`);
            if (person && !person.id) person.id = c.id;
        }
        result.contactsCreated = created.length;
    }
    const before = [...new Set(people.values())].filter((p) => !added.includes(p));
    const changed = before.filter((p) => p.dirty && p.id);
    await inParallel(changed, (p) => prisma.contact.update({ where: { id: p.id! }, data: contactData(p) }));
    result.contactsUpdated = changed.filter((p) => !p.own).length;
    const touched = new Set(personOfLine.values());
    result.contactsSkipped = before.filter((p) => touched.has(p) && !p.dirty && !p.own).length;

    if (added.length > 0 || changed.length > 0) await refreshCompanyStatus([...new Set([...added, ...changed].map((p) => p.companyId))]);

    if (options.history) {
        result.actionsCreated = await writeHistory(lines, options.history, {
            listId, missionId, startedAt,
            targetOf: (l) => {
                const companyId = companyIds.get(l.key);
                return companyId ? { companyId, contactId: personOfLine.get(l)?.id ?? null } : null;
            },
        });
    }
    return result;
}

/** A company is as complete as its best contact. */
async function refreshCompanyStatus(companyIds: string[]) {
    const contacts = await prisma.contact.findMany({ where: { companyId: { in: companyIds } }, select: { companyId: true, status: true } });
    const rank = { INCOMPLETE: 0, PARTIAL: 1, ACTIONABLE: 2 } as const;
    const best = new Map<string, keyof typeof rank>();
    for (const c of contacts) if (rank[c.status] >= rank[best.get(c.companyId) ?? "INCOMPLETE"]) best.set(c.companyId, c.status);
    for (const status of Object.keys(rank) as (keyof typeof rank)[]) {
        const ids = [...best.entries()].filter(([, s]) => s === status).map(([id]) => id);
        if (ids.length > 0) await prisma.company.updateMany({ where: { id: { in: ids } }, data: { status } });
    }
}

async function writeHistory(
    lines: Line[],
    history: HistoryOptions,
    ctx: { listId: string; missionId: string; startedAt: Date; targetOf: (l: Line) => { companyId: string; contactId: string | null } | null },
): Promise<number> {
    const fold = (v: string) => v.trim().toLowerCase();
    const results = new Map(history.statuses.filter((s) => s.actionResult).map((s) => [fold(s.csvValue), s.actionResult as ActionResult]));
    const channels = new Map(history.channels.map((c) => [fold(c.csvValue), c.channel]));
    if (results.size === 0) return 0;

    const campaignId = await historyCampaign(ctx.listId, ctx.missionId);
    const drafts: Prisma.ActionCreateManyInput[] = [];
    for (const l of lines) {
        const target = ctx.targetOf(l);
        if (!target) continue;
        for (const raw of readActions(l.row, history.columns, history.groups)) {
            const result = results.get(fold(raw.status));
            if (!result) continue;
            const createdAt = parseFileDate(raw.date);
            let callbackDate = parseFileDate(raw.callbackDate);
            // A meeting without its own slot keeps the date of the status.
            if (!callbackDate && (result === "MEETING_BOOKED" || result === "MEETING_CANCELLED")) callbackDate = createdAt;
            // A callback must still be ahead, or it lands « en retard » at once: next working day, 09:00.
            if (CALLBACK_RESULTS.has(result) && (!callbackDate || callbackDate.getTime() <= Date.now())) callbackDate = defaultCallbackDate();
            drafts.push({
                ...target, campaignId, sdrId: history.sdrId, result,
                channel: channels.get(fold(raw.channel)) ?? "CALL",
                note: raw.note || null,
                ...(createdAt ? { createdAt } : {}),
                ...(callbackDate ? { callbackDate } : {}),
            });
        }
    }
    if (drafts.length === 0) return 0;

    // The same call must not be logged twice when a file is sent again, or resumed after a cut.
    const logged = await prisma.action.findMany({
        where: { companyId: { in: [...new Set(drafts.map((d) => d.companyId!))] }, campaignId },
        select: { companyId: true, contactId: true, result: true, note: true, createdAt: true },
    });
    const keyOf = (a: { companyId?: string | null; contactId?: string | null; result: string; note?: string | null }, at: string) =>
        [a.companyId, a.contactId ?? "", a.result, a.note ?? "", at].join("|");
    const seen = new Set<string>();
    for (const a of logged) {
        seen.add(keyOf(a, a.createdAt.toISOString()));
        if (a.createdAt >= ctx.startedAt) seen.add(keyOf(a, ""));
    }
    const fresh = drafts.filter((d) => {
        const key = keyOf(d, d.createdAt ? new Date(d.createdAt).toISOString() : "");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    if (fresh.length > 0) await prisma.action.createMany({ data: fresh });
    return fresh.length;
}

/** Past calls need a campaign: the mission's own name, created once. */
async function historyCampaign(listId: string, missionId: string): Promise<string> {
    const list = await prisma.list.findUnique({ where: { id: listId }, select: { mission: { select: { name: true } } } });
    const name = list?.mission?.name?.trim() || "Historique import";
    const existing = await prisma.campaign.findFirst({ where: { missionId, name }, select: { id: true } });
    if (existing) return existing.id;
    const created = await prisma.campaign.create({
        data: {
            missionId,
            name,
            icp: "Import CSV historique",
            pitch: "Campagne générée automatiquement pour l'import d'historique d'actions depuis un CSV.",
            isActive: true,
        },
        select: { id: true },
    });
    return created.id;
}
