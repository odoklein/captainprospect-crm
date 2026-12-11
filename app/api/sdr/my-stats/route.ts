import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import type { ActionResult } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { countsAsCallWhere } from "@/lib/actions/no-call";
import { codesOfFamily } from "@/lib/manager-home/outcomes";
import { computeMyStats, myStatsRanges, type FollowUpRow } from "@/lib/sdr-stats/compute";
import { keptMeetingWhere } from "@/lib/sdr-stats/rules";
import type { MyStatsPeriod } from "@/lib/sdr-stats/types";

// ============================================
// GET /api/sdr/my-stats?period=today|week|month|quarter
// The signed-in user's own figures (never anyone else's: the SDR comes from the
// session, never from the query string): the « Mes stats » card of the calling
// screen and the /sdr/stats page. Rules in lib/sdr-stats/compute.ts and rules.ts.
// ============================================

const PERIODS: MyStatsPeriod[] = ["today", "week", "month", "quarter"];
const CALLBACK_CODES = codesOfFamily("callback") as ActionResult[];
/** Safety caps: an SDR sets far fewer callbacks than this in twelve weeks. */
const MAX_CALLBACKS = 3000;
const MAX_FOLLOW_UPS = 10000;

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const sdrId = session.user.id;
        const asked = new URL(request.url).searchParams.get("period") as MyStatsPeriod | null;
        const period = asked && PERIODS.includes(asked) ? asked : "week";
        const now = new Date();
        const ranges = myStatsRanges(period, now);
        const periodStart = ranges.start.toJSDate();
        // Rows written without a phone call (bulk « Hors cible », imported RDV) never count.
        const real = countsAsCallWhere();

        const [rows, callbacks, feedback] = await Promise.all([
            // Calls, and RDV booked on any channel.
            prisma.action.findMany({
                where: {
                    sdrId,
                    createdAt: { gte: ranges.previousStart.toJSDate(), lte: now },
                    AND: [real, { OR: [{ channel: "CALL" }, { result: "MEETING_BOOKED" }] }],
                },
                select: { createdAt: true, result: true, confirmationStatus: true, channel: true, contactId: true, companyId: true },
            }),
            // Callbacks set in the period whose time has come.
            prisma.action.findMany({
                where: {
                    sdrId,
                    result: { in: CALLBACK_CODES },
                    createdAt: { gte: periodStart, lte: now },
                    callbackDate: { not: null, lte: now },
                    AND: [real],
                },
                select: { createdAt: true, callbackDate: true, contactId: true, companyId: true },
                orderBy: { createdAt: "desc" },
                take: MAX_CALLBACKS,
            }),
            // RDV planned in the period (meeting date, else booking date) that have a feedback.
            prisma.action.findMany({
                where: {
                    sdrId,
                    ...keptMeetingWhere(),
                    meetingFeedback: { isNot: null },
                    AND: [
                        real,
                        {
                            OR: [
                                { callbackDate: { gte: periodStart, lte: now } },
                                { callbackDate: null, createdAt: { gte: periodStart, lte: now } },
                            ],
                        },
                    ],
                },
                select: { meetingFeedback: { select: { outcome: true } } },
            }),
        ]);

        // The next action on each callback's contact (or company): one bounded read.
        let followUps: FollowUpRow[] = [];
        if (callbacks.length > 0) {
            const contactIds = [...new Set(callbacks.map((c) => c.contactId).filter((id): id is string => !!id))];
            const companyIds = [...new Set(callbacks.filter((c) => !c.contactId).map((c) => c.companyId).filter((id): id is string => !!id))];
            const firstSet = callbacks.reduce((min, c) => (c.createdAt < min ? c.createdAt : min), callbacks[0].createdAt);
            followUps = await prisma.action.findMany({
                where: {
                    createdAt: { gt: firstSet, lte: now },
                    AND: [real, { OR: [{ contactId: { in: contactIds } }, { companyId: { in: companyIds } }] }],
                },
                select: { createdAt: true, contactId: true, companyId: true },
                orderBy: { createdAt: "asc" },
                take: MAX_FOLLOW_UPS,
            });
        }

        return NextResponse.json({
            success: true,
            data: computeMyStats(period, now, rows, {
                callbacks: callbacks.flatMap((c) => (c.callbackDate ? [{ createdAt: c.createdAt, callbackDate: c.callbackDate, contactId: c.contactId, companyId: c.companyId }] : [])),
                followUps,
                meetingOutcomes: feedback.flatMap((f) => (f.meetingFeedback ? [f.meetingFeedback.outcome] : [])),
            }),
        });
    } catch (error) {
        console.error("Error computing SDR own stats:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
