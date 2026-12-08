import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { computeMyStats, myStatsRanges } from "@/lib/sdr-stats/compute";
import type { MyStatsPeriod } from "@/lib/sdr-stats/types";

// ============================================
// GET /api/sdr/my-stats?period=week|month|quarter
// The signed-in user's own figures (never anyone else's): the « Mes stats » card
// of the calling screen and the /sdr/stats page. Rules in lib/sdr-stats/compute.ts.
// ============================================

const PERIODS: MyStatsPeriod[] = ["week", "month", "quarter"];

export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const asked = new URL(request.url).searchParams.get("period") as MyStatsPeriod | null;
        const period = asked && PERIODS.includes(asked) ? asked : "week";
        const now = new Date();
        const rows = await prisma.action.findMany({
            where: { sdrId: session.user.id, channel: "CALL", createdAt: { gte: myStatsRanges(period, now).previousStart.toJSDate() } },
            select: { createdAt: true, result: true, confirmationStatus: true },
        });
        return NextResponse.json({
            success: true,
            data: computeMyStats(period, now, rows.map((r) => ({ createdAt: r.createdAt, result: r.result, cancelled: r.confirmationStatus === "CANCELLED" }))),
        });
    } catch (error) {
        console.error("Error computing SDR own stats:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
