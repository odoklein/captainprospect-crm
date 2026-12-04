// Clean-up of a list's phone numbers (« base 3 » problem): imports pooled
// individual mobiles onto companies and copied numbers across many contacts, so
// SDRs dial numbers that belong to nobody in particular.
//
// findNumberIssues lists, for one list:
//   - orphans: mobiles held only as a company's secondary number (no person behind them)
//   - shared:  numbers held by two records or more, at least once as a secondary number
// fixNumber applies one decision to every record of the list.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { phoneKey } from "@/lib/exclusions/matching";
import { readAdditionalPhones } from "@/lib/phones/additional";
import { contactChanges } from "@/lib/contacts/history";

export interface NumberHolder {
    kind: "contact" | "company";
    id: string;
    companyId: string;
    name: string;
    companyName: string;
    on: "main" | "secondary";
}

export interface NumberIssue {
    key: string;
    phone: string;
    mobile: boolean;
    holders: NumberHolder[];
}

/** French mobile: 6 or 7 after the national prefix. */
export function isMobileKey(key: string): boolean {
    return key.length === 9 && (key.startsWith("6") || key.startsWith("7"));
}

async function loadList(listId: string) {
    return prisma.company.findMany({
        where: { listId },
        select: {
            id: true,
            name: true,
            phone: true,
            customData: true,
            contacts: { select: { id: true, firstName: true, lastName: true, title: true, email: true, phone: true, linkedin: true, additionalPhones: true, additionalEmails: true } },
        },
    });
}

function extrasOf(customData: unknown): string[] {
    const data = customData && typeof customData === "object" && !Array.isArray(customData) ? (customData as Record<string, unknown>) : {};
    return readAdditionalPhones(data.additionalPhones);
}

export async function findNumberIssues(listId: string): Promise<{
    orphans: NumberIssue[];
    shared: NumberIssue[];
    /** People of each orphan's company, to give the mobile to one of them. */
    companyContacts: Record<string, { id: string; name: string }[]>;
}> {
    const companies = await loadList(listId);
    const byKey = new Map<string, NumberIssue>();
    const add = (raw: string | null, holder: NumberHolder) => {
        const key = phoneKey(raw);
        if (!key || !raw) return;
        const issue = byKey.get(key) ?? { key, phone: raw.trim(), mobile: isMobileKey(key), holders: [] };
        if (!issue.holders.some((h) => h.kind === holder.kind && h.id === holder.id)) issue.holders.push(holder);
        byKey.set(key, issue);
    };

    for (const co of companies) {
        const coHolder = { kind: "company" as const, id: co.id, companyId: co.id, name: co.name, companyName: co.name };
        add(co.phone, { ...coHolder, on: "main" });
        for (const p of extrasOf(co.customData)) add(p, { ...coHolder, on: "secondary" });
        for (const c of co.contacts) {
            const name = [c.firstName, c.lastName].filter(Boolean).join(" ") || "Sans nom";
            const holder = { kind: "contact" as const, id: c.id, companyId: co.id, name, companyName: co.name };
            add(c.phone, { ...holder, on: "main" });
            for (const p of readAdditionalPhones(c.additionalPhones)) add(p, { ...holder, on: "secondary" });
        }
    }

    const orphans: NumberIssue[] = [];
    const shared: NumberIssue[] = [];
    for (const issue of byKey.values()) {
        const onlyCompanySecondary = issue.holders.every((h) => h.kind === "company" && h.on === "secondary");
        if (issue.mobile && onlyCompanySecondary) orphans.push(issue);
        else if (issue.holders.length >= 2 && issue.holders.some((h) => h.on === "secondary")) shared.push(issue);
    }
    shared.sort((a, b) => b.holders.length - a.holders.length);
    orphans.sort((a, b) => a.holders[0].companyName.localeCompare(b.holders[0].companyName, "fr"));

    const orphanCompanies = new Set(orphans.flatMap((o) => o.holders.map((h) => h.companyId)));
    const companyContacts: Record<string, { id: string; name: string }[]> = {};
    for (const co of companies) {
        if (!orphanCompanies.has(co.id)) continue;
        companyContacts[co.id] = co.contacts.map((c) => ({ id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(" ") || "Sans nom" }));
    }
    return { orphans, shared, companyContacts };
}

export type NumberFix =
    /** Remove the number from every secondary list of the list (main numbers stay). */
    | { action: "unlink"; key: string }
    /** Keep it only on one record (as main or secondary), remove it from the other secondary lists. */
    | { action: "keep"; key: string; holderKind: "contact" | "company"; holderId: string }
    /** Give it to one contact (main number if they have none), remove it from the secondary lists. */
    | { action: "assign"; key: string; contactId: string };

export interface ContactChange {
    contactId: string;
    summary: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
}

/** Applies `fix` to the list; returns the contact-level changes, for their history. */
export async function fixNumber(listId: string, fix: NumberFix): Promise<{ updated: number; contactChanges: ContactChange[] }> {
    const companies = await loadList(listId);
    const keep = fix.action === "keep" ? `${fix.holderKind}:${fix.holderId}` : fix.action === "assign" ? `contact:${fix.contactId}` : null;
    const without = (list: string[]) => list.filter((p) => phoneKey(p) !== fix.key);

    const writes: Prisma.PrismaPromise<unknown>[] = [];
    const changes: ContactChange[] = [];
    let phone: string | null = null;

    for (const co of companies) {
        const extras = extrasOf(co.customData);
        const found = extras.find((p) => phoneKey(p) === fix.key);
        if (found) phone ??= found;
        if (found && keep !== `company:${co.id}`) {
            const data = co.customData && typeof co.customData === "object" && !Array.isArray(co.customData) ? (co.customData as Record<string, unknown>) : {};
            writes.push(prisma.company.update({ where: { id: co.id }, data: { customData: { ...data, additionalPhones: without(extras) } as Prisma.InputJsonValue } }));
        }
        for (const c of co.contacts) {
            const list = readAdditionalPhones(c.additionalPhones);
            const own = list.find((p) => phoneKey(p) === fix.key);
            if (own) phone ??= own;
            if (phoneKey(c.phone) === fix.key) phone ??= c.phone;
            if (own && keep !== `contact:${c.id}`) {
                const next = { ...c, additionalPhones: without(list) };
                writes.push(prisma.contact.update({ where: { id: c.id }, data: { additionalPhones: next.additionalPhones } }));
                const diff = contactChanges(c, next);
                if (diff) changes.push({ contactId: c.id, ...diff });
            }
        }
    }

    if (fix.action === "assign" && phone) {
        const target = companies.flatMap((co) => co.contacts).find((c) => c.id === fix.contactId);
        if (!target) throw new Error("Ce contact n'est pas dans la liste");
        const list = readAdditionalPhones(target.additionalPhones);
        const alreadyHas = phoneKey(target.phone) === fix.key || list.some((p) => phoneKey(p) === fix.key);
        if (!alreadyHas) {
            const next = target.phone ? { ...target, additionalPhones: [...list, phone] } : { ...target, phone };
            writes.push(prisma.contact.update({ where: { id: target.id }, data: target.phone ? { additionalPhones: next.additionalPhones as string[] } : { phone } }));
            const diff = contactChanges(target, next);
            if (diff) changes.push({ contactId: target.id, ...diff });
        }
    }

    if (writes.length) await prisma.$transaction(writes);
    return { updated: writes.length, contactChanges: changes };
}
