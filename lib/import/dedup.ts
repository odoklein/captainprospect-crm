import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { companyNameKey } from "@/lib/exclusions/matching";
import { normalizeCompanyName } from "./normalize";
import { sameCompany } from "./plan";

// ============================================
// Shared CSV-import dedup logic.
// Used by both the real import route (app/api/lists/import/route.ts) and the
// pre-import simulation route (app/api/lists/import/simulate/route.ts) so the
// two can never drift out of sync on what counts as "a duplicate".
// ============================================

export type DuplicateStrategy = "smart_merge" | "skip" | "overwrite";
export type DuplicateScope = "list" | "mission";

export { normalizeCompanyName, normalizeEmail, normalizePersonName } from "./normalize";

export type CompanyMatch = {
    id: string;
    listId: string;
    hasActions: boolean;
    /** true when this match lives in a different list than the import target (mission-scope match). */
    crossList: boolean;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    size: string | null;
    phone: string | null;
    customData: unknown;
    createdAt: Date;
};

/** What the file says about a company, to recognise it under a slightly different name. */
export type CompanyHint = { website?: string | null; phone?: string | null };

/**
 * Resolve, for a set of normalized company names, the best existing match to dedup against.
 * - Always checks the target list first (one row, updated or left alone in place).
 * - When scope is "mission", also checks every other list of the mission; a company only found
 *   there is a cross-list match (see Company.linkedFromId in prisma/schema.prisma).
 * - The exact name wins. « BÉRANGER SARL » also finds « Beranger », but only when the website
 *   or the phone agrees (sameCompany): on the name alone, distinct companies would be merged.
 * - A same-list match always wins over a cross-list one.
 */
export async function resolveCompanyMatches(params: {
    listId: string;
    missionId: string | null;
    scope: DuplicateScope;
    normalizedNames: string[];
    hints?: Map<string, CompanyHint>;
}): Promise<Map<string, CompanyMatch>> {
    const { listId, missionId, scope, normalizedNames, hints } = params;
    const result = new Map<string, CompanyMatch>();

    const load = async (where: Prisma.CompanyWhereInput, crossList: boolean) => {
        const wanted = new Set(normalizedNames.filter((n) => !result.has(n)));
        if (wanted.size === 0) return;
        const loose = new Map<string, string[]>();
        for (const name of wanted) {
            const hint = hints?.get(name);
            const key = hint?.website || hint?.phone ? companyNameKey(name) : null;
            if (key) loose.set(key, [...(loose.get(key) ?? []), name]);
        }

        const rows = await prisma.company.findMany({
            where,
            select: {
                id: true,
                listId: true,
                name: true,
                industry: true,
                country: true,
                website: true,
                size: true,
                phone: true,
                customData: true,
                createdAt: true,
                _count: { select: { actions: true } },
            },
            orderBy: { createdAt: "asc" },
        });

        const near = new Map<string, CompanyMatch>();
        for (const { _count, ...row } of rows) {
            const match: CompanyMatch = { ...row, hasActions: _count.actions > 0, crossList };
            const exact = normalizeCompanyName(row.name);
            if (wanted.has(exact)) {
                // Several rows for one name: the one already worked is the one that matters.
                const before = result.get(exact);
                if (!before || (!before.hasActions && match.hasActions)) result.set(exact, match);
                continue;
            }
            for (const name of loose.get(companyNameKey(row.name) ?? "") ?? []) {
                if (!near.has(name) && sameCompany(hints!.get(name)!, row)) near.set(name, match);
            }
        }
        for (const [name, match] of near) if (!result.has(name)) result.set(name, match);
    };

    if (listId) await load({ listId }, false);
    if (scope === "mission" && missionId) await load({ list: { missionId }, listId: { not: listId } }, true);
    return result;
}

/**
 * Companies that already gave this client a meeting must not come back in a new
 * database: a fresh list for the same client would put an SDR on the phone to a
 * prospect who already has (or had) an RDV. Looked up across every mission of
 * the client, matched on the accent/legal-form-insensitive name key used by
 * exclusions, so "ACME SAS" in the new file catches "Acme" booked last month.
 *
 * Returns the subset of `normalizedNames` (normalizeCompanyName keys) to leave
 * out of the import.
 */
export async function findClientBookedCompanyNames(params: {
    missionId: string | null;
    normalizedNames: string[];
}): Promise<Set<string>> {
    const { missionId, normalizedNames } = params;
    const hit = new Set<string>();
    if (!missionId || normalizedNames.length === 0) return hit;

    const mission = await prisma.mission.findUnique({
        where: { id: missionId },
        select: { clientId: true },
    });
    if (!mission?.clientId) return hit;

    const booked = await prisma.company.findMany({
        where: {
            list: { mission: { clientId: mission.clientId } },
            OR: [
                { actions: { some: { result: "MEETING_BOOKED" } } },
                { contacts: { some: { actions: { some: { result: "MEETING_BOOKED" } } } } },
            ],
        },
        select: { name: true },
    });
    const bookedKeys = new Set(
        booked.map((c) => companyNameKey(c.name)).filter((k): k is string => !!k)
    );
    if (bookedKeys.size === 0) return hit;

    for (const n of normalizedNames) {
        const key = companyNameKey(n);
        if (key && bookedKeys.has(key)) hit.add(n);
    }
    return hit;
}
