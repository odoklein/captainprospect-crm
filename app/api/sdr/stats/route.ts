import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { DateTime } from "luxon";
import type { ActionResult } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { countsAsCallWhere } from "@/lib/actions/no-call";
import { codesOfFamily } from "@/lib/manager-home/outcomes";
import { APP_TIMEZONE, relativeChange } from "@/lib/stats/metrics";
import { keptMeetingWhere, personKey } from "@/lib/sdr-stats/rules";

// ============================================
// GET /api/sdr/stats
// Fetch SDR performance stats
//
// Same definitions as « Mes stats » (lib/sdr-stats/rules.ts):
// - an appel is a real call: Action.channel = CALL, not written without a call;
// - days are Europe/Paris days and the week starts on Monday;
// - a RDV is kept (MEETING_BOOKED, not refused at the SAS), on any channel;
// - contacts chauds (opportunitiesGenerated) are the distinct people (contact,
//   else company) whose call this week ended in the interested or callback
//   family: people, not calls;
// - weeklyProgress compares this week with last week up to the same moment,
//   in %, and is null when last week had no call at that moment.
// ============================================

// The families are plain strings; the Prisma enum only lists the same codes.
const CALLBACK_CODES = codesOfFamily("callback") as ActionResult[];
const HOT_CODES = [...codesOfFamily("interested"), ...codesOfFamily("callback")] as ActionResult[];

export async function GET() {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const sdrId = session.user.id;
        const now = DateTime.now().setZone(APP_TIMEZONE);
        const today = now.startOf("day");
        // ISO week: Monday 00:00 Paris.
        const weekStart = now.startOf("week");
        const lastWeekStart = weekStart.minus({ weeks: 1 });
        const nowDate = now.toJSDate();

        const real = countsAsCallWhere();
        const callOnly = { sdrId, channel: "CALL" as const, AND: [real] };

        const [actionsToday, meetingsBooked, callbacksPending, hotRows, thisWeekActions, lastWeekActions] =
            await Promise.all([
                prisma.action.count({
                    where: { ...callOnly, createdAt: { gte: today.toJSDate() } },
                }),
                prisma.action.count({
                    where: {
                        sdrId,
                        ...keptMeetingWhere(),
                        AND: [real],
                        createdAt: { gte: weekStart.toJSDate() },
                    },
                }),
                // A callback is pending while its scheduled date is still ahead; a
                // callback logged this week without a date is still to be handled.
                prisma.action.count({
                    where: {
                        ...callOnly,
                        result: { in: CALLBACK_CODES },
                        OR: [
                            { callbackDate: { gte: nowDate } },
                            { callbackDate: null, createdAt: { gte: weekStart.toJSDate() } },
                        ],
                    },
                }),
                prisma.action.findMany({
                    where: {
                        ...callOnly,
                        result: { in: HOT_CODES },
                        createdAt: { gte: weekStart.toJSDate() },
                    },
                    select: { contactId: true, companyId: true },
                    distinct: ["contactId", "companyId"],
                }),
                prisma.action.count({
                    where: { ...callOnly, createdAt: { gte: weekStart.toJSDate() } },
                }),
                prisma.action.count({
                    where: {
                        ...callOnly,
                        // Same stretch: Monday until the same weekday and time.
                        createdAt: { gte: lastWeekStart.toJSDate(), lte: now.minus({ weeks: 1 }).toJSDate() },
                    },
                }),
            ]);

        const hotPeople = new Set(hotRows.map((r) => personKey(r.contactId, r.companyId)).filter((k): k is string => k !== null));

        // Keep the real sign: a drop is information. No base, no percentage.
        const change = relativeChange(thisWeekActions, lastWeekActions);
        const weeklyProgress = change === null ? null : Math.round(change);

        return NextResponse.json({
            success: true,
            data: {
                actionsToday,
                meetingsBooked,
                callbacksPending,
                opportunitiesGenerated: hotPeople.size,
                weeklyProgress,
            },
        });
    } catch (error) {
        console.error("Error fetching SDR stats:", error);
        return NextResponse.json(
            { success: false, error: "Erreur serveur" },
            { status: 500 }
        );
    }
}
