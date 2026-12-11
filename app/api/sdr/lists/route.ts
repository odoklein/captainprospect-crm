import { CALL_STATUSES, codesOfStatus, WRONG_PERSON_CODE } from "@/lib/statuses/catalog";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSdrMissionScope, missionRunningTodayWhere } from "@/lib/sdr-today-missions";

// ============================================
// GET /api/sdr/lists
// Active lists available for the calling screens (SDR, BD, booker, manager).
//
// Scope, same rule as the queue and the callbacks:
//   SDR      → missions of today's planning (getSdrMissionScope)
//   BD       → missions they are assigned to (SDRAssignment)
//   BOOKER   → every running mission
//   MANAGER  → every running mission
// Any other role is refused.
//
// Figures per list (whole team, since the list was created):
//   prospects = contacts of the list, plus companies of the list without a contact
//   treated   = prospects with at least one action on the list's mission
//   remaining = prospects whose last action on the mission is not a final result
//   progress  = treated / prospects, in percent (never above 100)
// ============================================

const ALLOWED_ROLES = new Set(["SDR", "BUSINESS_DEVELOPER", "BOOKER", "MANAGER"]);

/** Mission ids the caller may see, or null when every running mission is allowed. */
async function missionScopeOf(userId: string, role: string): Promise<string[] | null> {
    if (role === "SDR") return getSdrMissionScope(userId, role);
    if (role === "BUSINESS_DEVELOPER") {
        const assignments = await prisma.sDRAssignment.findMany({
            where: { sdrId: userId },
            select: { missionId: true },
        });
        return [...new Set(assignments.map((a) => a.missionId))];
    }
    return null;
}

/** Results after which a prospect is not worked again on the mission. */
const FINAL_RESULTS = [
    ...CALL_STATUSES.filter((s) => s.group === "close").flatMap((s) => codesOfStatus(s.code)),
    ...codesOfStatus("MEETING_BOOKED"),
    ...codesOfStatus(WRONG_PERSON_CODE),
];

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const role = (session.user as { role?: string }).role ?? "";
        if (!ALLOWED_ROLES.has(role)) {
            return NextResponse.json(
                { success: false, error: "Accès non autorisé" },
                { status: 403 }
            );
        }

        const { searchParams } = new URL(request.url);
        const missionId = searchParams.get("missionId");

        const scope = await missionScopeOf(session.user.id, role);
        if (scope !== null && (scope.length === 0 || (missionId && !scope.includes(missionId)))) {
            return NextResponse.json({ success: true, data: [] });
        }

        // Both conditions on the mission id must hold: the requested mission AND the scope.
        const missionIdFilters: Prisma.MissionWhereInput[] = [
            ...(missionId ? [{ id: missionId }] : []),
            ...(scope !== null ? [{ id: { in: scope } }] : []),
        ];

        const lists = await prisma.list.findMany({
            where: {
                isActive: true,
                mission: {
                    isActive: true,
                    ...missionRunningTodayWhere(),
                    ...(missionIdFilters.length > 0 ? { AND: missionIdFilters } : {}),
                },
            },
            include: {
                mission: {
                    select: {
                        id: true,
                        name: true,
                        channel: true,
                        client: {
                            select: {
                                name: true,
                            },
                        },
                    },
                },
                _count: {
                    select: {
                        companies: true,
                    },
                },
            },
            orderBy: {
                createdAt: "desc",
            },
        });

        if (lists.length === 0) {
            return NextResponse.json({
                success: true,
                data: [],
            });
        }

        const listIds = lists.map((list) => list.id);

        const [statusRows, progressRows] = await Promise.all([
            // Data quality of the contacts (actionable / partial / incomplete).
            prisma.$queryRaw<Array<{ listId: string; status: string; count: bigint }>>`
                SELECT
                    co."listId" AS "listId",
                    c.status::text AS status,
                    COUNT(*)::bigint AS count
                FROM "Contact" c
                INNER JOIN "Company" co ON c."companyId" = co.id
                WHERE co."listId" IN (${Prisma.join(listIds)})
                GROUP BY co."listId", c.status
            `,
            // One row per prospect (a contact, or a company without contact), with the
            // last action on the list's mission: contact actions for a contact,
            // company actions for a company without contact.
            prisma.$queryRaw<Array<{ listId: string; total: bigint; treated: bigint; remaining: bigint }>>`
                WITH prospects AS (
                    SELECT
                        co."listId" AS "listId",
                        l."missionId" AS "missionId",
                        co.id AS "companyId",
                        c.id AS "contactId"
                    FROM "Company" co
                    INNER JOIN "List" l ON l.id = co."listId"
                    LEFT JOIN "Contact" c ON c."companyId" = co.id
                    WHERE co."listId" IN (${Prisma.join(listIds)})
                )
                SELECT
                    p."listId" AS "listId",
                    COUNT(*)::bigint AS total,
                    COUNT(*) FILTER (WHERE COALESCE(lc.result, lk.result) IS NOT NULL)::bigint AS treated,
                    COUNT(*) FILTER (
                        WHERE COALESCE(lc.result, lk.result) IS NULL
                           OR COALESCE(lc.result, lk.result) NOT IN (${Prisma.join(FINAL_RESULTS)})
                    )::bigint AS remaining
                FROM prospects p
                LEFT JOIN LATERAL (
                    SELECT a.result::text AS result
                    FROM "Action" a
                    INNER JOIN "Campaign" ca ON ca.id = a."campaignId"
                    WHERE p."contactId" IS NOT NULL
                      AND a."contactId" = p."contactId"
                      AND ca."missionId" = p."missionId"
                    ORDER BY a."createdAt" DESC
                    LIMIT 1
                ) lc ON true
                LEFT JOIN LATERAL (
                    SELECT a.result::text AS result
                    FROM "Action" a
                    INNER JOIN "Campaign" ca ON ca.id = a."campaignId"
                    WHERE p."contactId" IS NULL
                      AND a."companyId" = p."companyId"
                      AND ca."missionId" = p."missionId"
                    ORDER BY a."createdAt" DESC
                    LIMIT 1
                ) lk ON true
                GROUP BY p."listId"
            `,
        ]);

        const completenessByList = new Map<
            string,
            { total: number; actionable: number; partial: number; incomplete: number }
        >();
        for (const row of statusRows) {
            const entry = completenessByList.get(row.listId) ?? {
                total: 0,
                actionable: 0,
                partial: 0,
                incomplete: 0,
            };
            const count = Number(row.count);
            entry.total += count;
            if (row.status === "ACTIONABLE") entry.actionable += count;
            else if (row.status === "PARTIAL") entry.partial += count;
            else if (row.status === "INCOMPLETE") entry.incomplete += count;
            completenessByList.set(row.listId, entry);
        }

        const progressByList = new Map(
            progressRows.map((row) => [
                row.listId,
                { total: Number(row.total), treated: Number(row.treated), remaining: Number(row.remaining) },
            ])
        );

        const listsWithStats = lists.map((list) => {
            const stats = completenessByList.get(list.id) ?? {
                total: 0,
                actionable: 0,
                partial: 0,
                incomplete: 0,
            };
            const p = progressByList.get(list.id) ?? { total: 0, treated: 0, remaining: 0 };

            return {
                id: list.id,
                name: list.name,
                type: list.type,
                source: list.source,
                mission: list.mission,
                companiesCount: list._count.companies,
                contactsCount: stats.total,
                prospectsCount: p.total,
                treatedCount: p.treated,
                remainingCount: p.remaining,
                /** @deprecated same figure as treatedCount, kept for older screens. */
                contactedCount: p.treated,
                completeness: {
                    actionable: stats.actionable,
                    partial: stats.partial,
                    incomplete: stats.incomplete,
                },
                progress: p.total > 0 ? Math.min(100, Math.round((p.treated / p.total) * 100)) : 0,
                createdAt: list.createdAt,
            };
        });

        return NextResponse.json({
            success: true,
            data: listsWithStats,
        });
    } catch (error) {
        console.error("Error fetching SDR lists:", error);
        return NextResponse.json(
            { success: false, error: "Erreur serveur" },
            { status: 500 }
        );
    }
}
