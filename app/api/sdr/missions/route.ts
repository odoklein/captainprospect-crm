import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { SDR_VISIBLE_MISSION_STATUSES } from "@/lib/constants/missionStatus";
import { CALL_STATUSES, codesOfStatus, WRONG_PERSON_CODE } from "@/lib/statuses/catalog";
import { getSdrMissionScope, missionRunningTodayWhere } from "@/lib/sdr-today-missions";

// ============================================
// GET /api/sdr/missions
// Missions the caller works on, with their progress.
//
// Scope (same rule as /api/sdr/lists, the queue and the callbacks):
//   SDR      → missions of today's planning (getSdrMissionScope)
//   BD       → missions they are assigned to (SDRAssignment)
//   BOOKER   → every running mission
//   MANAGER  → every running mission
//
// Progress uses the definition of /api/sdr/lists, so a list and its mission
// read the same way:
//   prospects = contacts, plus companies without a contact, of the mission's lists
//   treated   = prospects with at least one action on the mission
//   contactsRemaining = prospects whose last action is not a final result
// ============================================

const ALLOWED_ROLES = new Set(["SDR", "BUSINESS_DEVELOPER", "BOOKER", "MANAGER"]);

/** Results after which a prospect is not worked again on the mission. */
const FINAL_RESULTS = [
    ...CALL_STATUSES.filter((s) => s.group === "close").flatMap((s) => codesOfStatus(s.code)),
    ...codesOfStatus("MEETING_BOOKED"),
    ...codesOfStatus(WRONG_PERSON_CODE),
];

export async function GET() {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const role = session.user.role;
        if (!ALLOWED_ROLES.has(role)) {
            return NextResponse.json(
                { success: false, error: "Accès non autorisé" },
                { status: 403 }
            );
        }

        const baseMissionInclude = {
            client: { select: { id: true, name: true } },
            lists: {
                select: {
                    id: true,
                    name: true,
                    _count: { select: { companies: true } },
                },
            },
            _count: { select: { campaigns: true, lists: true } },
            defaultMailbox: { select: { id: true, email: true, displayName: true } },
        } as const;

        // SDRs are limited to missions in today's planning (ScheduleBlock), unless they
        // hold the « changer de mission sans planning » permission (getSdrMissionScope).
        // BDs see the missions they are assigned to.
        let scopedMissionIds: string[] | null = null;
        if (role === "SDR") {
            scopedMissionIds = await getSdrMissionScope(session.user.id, role);
        } else if (role === "BUSINESS_DEVELOPER") {
            const assignments = await prisma.sDRAssignment.findMany({
                where: { sdrId: session.user.id },
                select: { missionId: true },
            });
            scopedMissionIds = [...new Set(assignments.map((a) => a.missionId))];
        }
        if (scopedMissionIds !== null && scopedMissionIds.length === 0) {
            return NextResponse.json({ success: true, data: [] });
        }

        const missionsRaw = await prisma.mission.findMany({
            where: {
                status: { in: SDR_VISIBLE_MISSION_STATUSES },
                ...missionRunningTodayWhere(),
                ...(scopedMissionIds ? { id: { in: scopedMissionIds } } : {}),
            },
            include: baseMissionInclude,
            orderBy: { createdAt: "desc" },
        });

        if (missionsRaw.length === 0) {
            return NextResponse.json({
                success: true,
                data: [],
            });
        }

        const missionIds = missionsRaw.map((mission) => mission.id);
        const progressRows = await prisma.$queryRaw<
            Array<{ missionId: string; total: bigint; treated: bigint; remaining: bigint }>
        >`
            WITH prospects AS (
                SELECT
                    l."missionId" AS "missionId",
                    co.id AS "companyId",
                    c.id AS "contactId"
                FROM "Company" co
                INNER JOIN "List" l ON l.id = co."listId"
                LEFT JOIN "Contact" c ON c."companyId" = co.id
                WHERE l."missionId" IN (${Prisma.join(missionIds)})
            )
            SELECT
                p."missionId" AS "missionId",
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
            GROUP BY p."missionId"
        `;

        const progressByMission = new Map(
            progressRows.map((row) => [
                row.missionId,
                { total: Number(row.total), treated: Number(row.treated), remaining: Number(row.remaining) },
            ])
        );

        const missions = missionsRaw.map((mission) => {
            const p = progressByMission.get(mission.id) ?? { total: 0, treated: 0, remaining: 0 };
            const progress = p.total > 0 ? Math.min(100, Math.round((p.treated / p.total) * 100)) : 0;

            return {
                id: mission.id,
                name: mission.name,
                channel: mission.channel,
                client: mission.client,
                defaultMailboxId: mission.defaultMailboxId ?? null,
                progress,
                prospectsCount: p.total,
                treatedCount: p.treated,
                contactsRemaining: p.remaining,
                _count: mission._count,
                lists: mission.lists.map((l) => ({ id: l.id, name: l.name })), // Include lists for import modal
            };
        });

        return NextResponse.json({
            success: true,
            data: missions,
        });
    } catch (error) {
        console.error("Error fetching SDR missions:", error);
        return NextResponse.json(
            { success: false, error: "Erreur serveur" },
            { status: 500 }
        );
    }
}
