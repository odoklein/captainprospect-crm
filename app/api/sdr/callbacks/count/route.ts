import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { findLiveCallbacks, type CallbackScope } from "@/lib/callbacks/pending";
import { isCallbackDue } from "@/lib/callbacks/due";

// ============================================
// GET /api/sdr/callbacks/count
// Sidebar badge. Counts exactly what the Rappels page shows by default
// (GET /api/sdr/callbacks without filters), with the same "pending" rule
// (lib/callbacks/pending.ts):
//   - SDR: own callbacks + orphaned callbacks on their assigned missions;
//   - BD: every callback on their assigned missions;
//   - Booker: every callback.
// `assignedOnly` is accepted for backward compatibility and has no effect.
// dueCount follows lib/callbacks/due.ts (late, or due within 30 minutes);
// callbacks without a time are counted apart in undatedCount.
// ============================================

export async function GET() {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user?.id) {
            return NextResponse.json(
                { success: false, error: "Non autorisé" },
                { status: 401 }
            );
        }

        const userRole = (session.user as { role?: string }).role;
        const isBusinessDeveloper = userRole === "BUSINESS_DEVELOPER";
        const isBooker = userRole === "BOOKER";

        const assignedMissionIds = isBooker
            ? []
            : (
                  await prisma.sDRAssignment.findMany({
                      where: { sdrId: session.user.id },
                      select: { missionId: true },
                  })
              ).map((a) => a.missionId);

        const scope: CallbackScope = {};
        if (isBusinessDeveloper) {
            if (assignedMissionIds.length === 0) {
                return NextResponse.json({ success: true, count: 0, dueCount: 0, undatedCount: 0, nextCallbackDate: null, nextName: null });
            }
            scope.missionIds = assignedMissionIds;
        } else if (!isBooker) {
            scope.sdrIds = [session.user.id];
            scope.orphanMissionIds = assignedMissionIds;
        }

        const live = await findLiveCallbacks(scope);
        const now = Date.now();
        const nextRow = live
            .filter((c) => c.callbackDate && new Date(c.callbackDate).getTime() >= now)
            .sort((a, b) => new Date(a.callbackDate!).getTime() - new Date(b.callbackDate!).getTime())[0];

        // Who it is: the « Rappels » card of the calling screen names them.
        const nextAction = nextRow
            ? await prisma.action.findUnique({
                  where: { id: nextRow.id },
                  select: { contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } }, company: { select: { name: true } } },
              })
            : null;
        const nextName =
            [nextAction?.contact?.firstName, nextAction?.contact?.lastName].filter(Boolean).join(" ") ||
            nextAction?.contact?.company?.name ||
            nextAction?.company?.name ||
            null;

        // « À faire » now (late, or due within 30 minutes): the rail's Agenda badge.
        // A callback with no time is not « à faire maintenant »: counted apart.
        const nowDate = new Date(now);
        const dueCount = live.filter((c) => isCallbackDue(c.callbackDate, nowDate)).length;
        const undatedCount = live.filter((c) => !c.callbackDate).length;

        return NextResponse.json({
            success: true,
            count: live.length,
            dueCount,
            undatedCount,
            nextCallbackDate: nextRow?.callbackDate ? new Date(nextRow.callbackDate).toISOString() : null,
            nextName,
        });
    } catch (error) {
        console.error("Error fetching callback count:", error);
        return NextResponse.json(
            { success: false, error: "Erreur serveur" },
            { status: 500 }
        );
    }
}
