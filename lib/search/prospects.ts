// Prospect search across every base (list) a user can work, like a drive search:
// one box, names or numbers, contacts and companies.
//
// - Names: each word must appear in the first name, last name, email or company
//   name, so "Jean Dupont" finds Jean Dupont (a single "contains" on one column
//   never did).
// - Numbers: digits only, the +33 / 0033 / 0 prefix ignored, matched against
//   main AND secondary numbers of contacts and companies (secondary numbers in
//   either storage form, see lib/phones/additional.ts).
// - Scope: the lists of `missionIds` (null = whole CRM, for managers).

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface ProspectHit {
    /** null: the company itself (its switchboard), no person. */
    contactId: string | null;
    companyId: string;
    name: string;
    firstName: string | null;
    lastName: string | null;
    companyName: string;
    title: string | null;
    phone: string | null;
    email: string | null;
    linkedin: string | null;
    company: { id: string; name: string; industry: string | null; website: string | null; country: string | null; phone: string | null };
    listId: string;
    listName: string;
    missionId: string;
    missionName: string;
    /** What matched: a name, the main number, or a secondary number. */
    matchedOn: "name" | "phone" | "secondary";
}

const MAX_PHONE_ROWS = 60;

/** Digits a number search compares, without the +33 / 0033 / 0 prefix; "" when too short. */
export function phoneNeedle(q: string): string {
    const digits = q.replace(/\D/g, "");
    if (digits.length < 6) return "";
    const national = digits.startsWith("0033") ? digits.slice(4) : digits.startsWith("33") && digits.length > 9 ? digits.slice(2) : digits;
    return national.replace(/^0+/, "").slice(-9);
}

/** True when the query reads as a phone number rather than a name. */
function looksLikePhone(q: string): boolean {
    const digits = q.replace(/\D/g, "");
    return digits.length >= 6 && digits.length >= q.replace(/[\s+().-]/g, "").length - 1;
}

const companySelect = {
    id: true,
    name: true,
    industry: true,
    website: true,
    country: true,
    phone: true,
    listId: true,
    list: { select: { name: true, missionId: true, mission: { select: { name: true } } } },
} as const;

type CompanyRow = Prisma.CompanyGetPayload<{ select: typeof companySelect }>;

function companyPart(co: CompanyRow) {
    return {
        companyId: co.id,
        companyName: co.name,
        company: { id: co.id, name: co.name, industry: co.industry, website: co.website, country: co.country, phone: co.phone },
        listId: co.listId,
        listName: co.list.name,
        missionId: co.list.missionId,
        missionName: co.list.mission.name,
    };
}

function fullName(first: string | null, last: string | null): string {
    return [first, last].filter(Boolean).join(" ").trim();
}

export async function searchProspects({
    q,
    missionIds,
    limit = 20,
}: {
    q: string;
    /** Missions whose lists are searched; null searches the whole CRM. */
    missionIds: string[] | null;
    limit?: number;
}): Promise<ProspectHit[]> {
    const query = q.trim();
    if (query.length < 2 || (missionIds && missionIds.length === 0)) return [];

    const listScope: Prisma.CompanyWhereInput = missionIds ? { list: { missionId: { in: missionIds } } } : {};
    const needle = phoneNeedle(query);

    if (needle && looksLikePhone(query)) return searchByPhone(needle, missionIds, limit);

    const words = query.split(/\s+/).filter(Boolean).slice(0, 5);
    const [contacts, companies] = await Promise.all([
        prisma.contact.findMany({
            where: {
                company: listScope,
                AND: words.map((w) => ({
                    OR: [
                        { firstName: { contains: w, mode: "insensitive" as const } },
                        { lastName: { contains: w, mode: "insensitive" as const } },
                        { email: { contains: w, mode: "insensitive" as const } },
                        { company: { name: { contains: w, mode: "insensitive" as const } } },
                    ],
                })),
            },
            select: { id: true, firstName: true, lastName: true, title: true, phone: true, email: true, linkedin: true, company: { select: companySelect } },
            orderBy: { updatedAt: "desc" },
            take: limit,
        }),
        prisma.company.findMany({
            where: { ...listScope, AND: words.map((w) => ({ name: { contains: w, mode: "insensitive" as const } })) },
            select: companySelect,
            orderBy: { updatedAt: "desc" },
            take: limit,
        }),
    ]);

    const hits: ProspectHit[] = contacts.map((c) => ({
        ...companyPart(c.company),
        contactId: c.id,
        name: fullName(c.firstName, c.lastName) || c.company.name,
        firstName: c.firstName,
        lastName: c.lastName,
        title: c.title,
        phone: c.phone,
        email: c.email,
        linkedin: c.linkedin,
        matchedOn: "name",
    }));
    // A company appears on its own only when none of its people is already listed.
    const withPeople = new Set(hits.map((h) => h.companyId));
    for (const co of companies) {
        if (withPeople.has(co.id)) continue;
        hits.push({ ...companyPart(co), contactId: null, name: co.name, firstName: null, lastName: null, title: null, phone: co.phone, email: null, linkedin: null, matchedOn: "name" });
    }
    return hits.slice(0, limit);
}

// Secondary numbers: a JSON list, or the legacy "a, b" string some imports wrote.
const contactExtras = Prisma.sql`
    CASE jsonb_typeof(c."additionalPhones")
         WHEN 'array' THEN c."additionalPhones"
         WHEN 'string' THEN to_jsonb(regexp_split_to_array(c."additionalPhones" #>> '{}', '[,;]'))
         ELSE '[]'::jsonb END`;
const companyExtras = Prisma.sql`
    CASE jsonb_typeof(co."customData"->'additionalPhones')
         WHEN 'array' THEN co."customData"->'additionalPhones'
         WHEN 'string' THEN to_jsonb(regexp_split_to_array(co."customData"->>'additionalPhones', '[,;]'))
         ELSE '[]'::jsonb END`;

async function searchByPhone(needle: string, missionIds: string[] | null, limit: number): Promise<ProspectHit[]> {
    const pattern = `%${needle}%`;
    const digits = (col: Prisma.Sql) => Prisma.sql`regexp_replace(COALESCE(${col}, ''), '[^0-9]', '', 'g')`;
    const scope = missionIds
        ? Prisma.sql`AND co."listId" IN (SELECT l.id FROM "List" l WHERE l."missionId" IN (${Prisma.join(missionIds)}))`
        : Prisma.empty;

    const [contactRows, companyRows] = await Promise.all([
        prisma.$queryRaw<{ id: string; main: boolean }[]>(Prisma.sql`
            SELECT c.id, ${digits(Prisma.sql`c.phone`)} LIKE ${pattern} AS main
            FROM "Contact" c
            JOIN "Company" co ON co.id = c."companyId"
            WHERE (${digits(Prisma.sql`c.phone`)} LIKE ${pattern}
                   OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(${contactExtras}) AS p(v)
                              WHERE regexp_replace(p.v, '[^0-9]', '', 'g') LIKE ${pattern}))
            ${scope}
            ORDER BY main DESC
            LIMIT ${MAX_PHONE_ROWS}
        `),
        prisma.$queryRaw<{ id: string; main: boolean }[]>(Prisma.sql`
            SELECT co.id, ${digits(Prisma.sql`co.phone`)} LIKE ${pattern} AS main
            FROM "Company" co
            WHERE (${digits(Prisma.sql`co.phone`)} LIKE ${pattern}
                   OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(${companyExtras}) AS p(v)
                              WHERE regexp_replace(p.v, '[^0-9]', '', 'g') LIKE ${pattern}))
            ${scope}
            ORDER BY main DESC
            LIMIT ${MAX_PHONE_ROWS}
        `),
    ]);

    const contactMain = new Map(contactRows.map((r) => [r.id, r.main]));
    const [contacts, companies] = await Promise.all([
        contactRows.length
            ? prisma.contact.findMany({
                  where: { id: { in: contactRows.map((r) => r.id) } },
                  select: { id: true, firstName: true, lastName: true, title: true, phone: true, email: true, linkedin: true, company: { select: companySelect } },
              })
            : Promise.resolve([]),
        companyRows.length ? prisma.company.findMany({ where: { id: { in: companyRows.map((r) => r.id) } }, select: companySelect }) : Promise.resolve([]),
    ]);
    const companyMain = new Map(companyRows.map((r) => [r.id, r.main]));

    const hits: ProspectHit[] = [
        ...contacts.map((c) => ({
            ...companyPart(c.company),
            contactId: c.id,
            name: fullName(c.firstName, c.lastName) || c.company.name,
            firstName: c.firstName,
            lastName: c.lastName,
            title: c.title,
            phone: c.phone,
            email: c.email,
            linkedin: c.linkedin,
            matchedOn: contactMain.get(c.id) ? ("phone" as const) : ("secondary" as const),
        })),
        ...companies.map((co) => ({
            ...companyPart(co),
            contactId: null,
            name: co.name,
            firstName: null,
            lastName: null,
            title: null,
            phone: co.phone,
            email: null,
            linkedin: null,
            matchedOn: companyMain.get(co.id) ? ("phone" as const) : ("secondary" as const),
        })),
    ];
    // Main-number matches first: that is almost always who the SDR is looking for.
    hits.sort((a, b) => Number(b.matchedOn === "phone") - Number(a.matchedOn === "phone"));
    return hits.slice(0, limit);
}
