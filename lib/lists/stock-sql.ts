import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ListReach } from "./stock";

// What is left to call, counted as the SDR queue sees it
// (lib/sdr-queue/load-action-queue.ts): one prospect per contact, plus one per
// company nobody is named at. A contact without a direct number is reached
// through the company's. « Ne plus contacter » is never left to call.
//
// This used to be read from Company.status (« fiche complète »), which says
// nothing about phones: full lists showed as empty and offered « Archiver ».

export function listReachSql(listIds: string[]): Prisma.Sql {
    const filled = (column: Prisma.Sql) => Prisma.sql`NULLIF(TRIM(${column}), '') IS NOT NULL`;
    const companyPhone = Prisma.sql`(${filled(Prisma.sql`co.phone`)} OR ${filled(Prisma.sql`co."customData"->'additionalPhones'->>0`)})`;
    return Prisma.sql`
        WITH prospects AS (
            SELECT
                co."listId" AS list_id,
                (${filled(Prisma.sql`c.phone`)} OR ${companyPhone}) AS has_phone,
                ${filled(Prisma.sql`c.email`)} AS has_email,
                (c."excludedAt" IS NOT NULL OR co."excludedAt" IS NOT NULL) AS excluded,
                EXISTS (SELECT 1 FROM "Action" a WHERE a."contactId" = c.id) AS treated
            FROM "Company" co
            INNER JOIN "Contact" c ON c."companyId" = co.id
            WHERE co."listId" IN (${Prisma.join(listIds)})
            UNION ALL
            SELECT
                co."listId",
                ${companyPhone},
                FALSE,
                co."excludedAt" IS NOT NULL,
                EXISTS (SELECT 1 FROM "Action" a WHERE a."companyId" = co.id)
            FROM "Company" co
            WHERE co."listId" IN (${Prisma.join(listIds)})
              AND NOT EXISTS (SELECT 1 FROM "Contact" c WHERE c."companyId" = co.id)
        )
        SELECT
            list_id,
            COUNT(*)::int AS prospects,
            (COUNT(*) FILTER (WHERE treated))::int AS treated,
            (COUNT(*) FILTER (WHERE NOT treated AND NOT excluded AND has_phone))::int AS to_call,
            (COUNT(*) FILTER (WHERE NOT treated AND NOT excluded AND NOT has_phone AND has_email))::int AS email_only,
            (COUNT(*) FILTER (WHERE NOT treated AND excluded))::int AS excluded
        FROM prospects
        GROUP BY list_id
    `;
}

interface Row {
    list_id: string;
    prospects: number;
    treated: number;
    to_call: number;
    email_only: number;
    excluded: number;
}

/** Keyed by list id; an empty list has no entry (EMPTY_REACH). */
export async function fetchListReach(listIds: string[]): Promise<Map<string, ListReach>> {
    if (listIds.length === 0) return new Map();
    const rows = await prisma.$queryRaw<Row[]>(listReachSql(listIds));
    return new Map(
        rows.map((r) => [
            r.list_id,
            { prospects: r.prospects, treated: r.treated, toCall: r.to_call, emailOnly: r.email_only, excluded: r.excluded },
        ]),
    );
}
