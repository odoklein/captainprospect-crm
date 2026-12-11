import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { DateTime } from "luxon";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { unreadCount } from "@/lib/messaging/sms";
import { APP_TIMEZONE } from "@/lib/stats/metrics";
import { keptMeetingWhere } from "@/lib/sdr-stats/rules";

// ============================================
// GET /api/sdr/quick-access
// What the quick-access cards of the calling screen need and no other request
// already loads: the signed-in SDR's next RDV and their unread SMS.
// Callbacks come from /api/sdr/callbacks/count, the week from /api/sdr/my-stats.
// ============================================

export async function GET() {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const now = DateTime.now().setZone(APP_TIMEZONE);
        // Kept RDV (lib/sdr-stats/rules.ts), any channel. Imported RDV stay in:
        // they were not booked by a call, but the meeting is real.
        const upcoming = { sdrId: session.user.id, ...keptMeetingWhere() };
        const [next, upcomingCount, todayLeft, unreadSms] = await Promise.all([
            prisma.action.findFirst({
                where: { ...upcoming, callbackDate: { gte: now.toJSDate() } },
                orderBy: { callbackDate: "asc" },
                select: {
                    callbackDate: true,
                    contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
                    company: { select: { name: true } },
                },
            }),
            prisma.action.count({ where: { ...upcoming, callbackDate: { gte: now.toJSDate() } } }),
            prisma.action.count({ where: { ...upcoming, callbackDate: { gte: now.toJSDate(), lte: now.endOf("day").toJSDate() } } }),
            unreadCount(session.user.id).catch(() => 0),
        ]);
        const company = next?.contact?.company?.name ?? next?.company?.name ?? null;
        const person = [next?.contact?.firstName, next?.contact?.lastName].filter(Boolean).join(" ");

        return NextResponse.json({
            success: true,
            data: {
                rdv: {
                    upcoming: upcomingCount,
                    today: todayLeft,
                    next: next?.callbackDate ? { at: next.callbackDate.toISOString(), name: person || company || "RDV", company: person ? company : null } : null,
                },
                unreadSms,
            },
        });
    } catch (error) {
        console.error("Error loading SDR quick access:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
