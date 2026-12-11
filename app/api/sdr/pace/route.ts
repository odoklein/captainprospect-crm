import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { computeSdrPaceFor } from "@/lib/sdr-pace/server";

// ============================================
// GET /api/sdr/pace
// Where the SDR stands against today's call pace: calls done, calls expected at
// this point of their effective calling time, and the resulting status.
// The computation lives in lib/sdr-pace/server.ts (shared with the agent).
// ============================================

/** Allo slow to answer: show the CRM count; the Allo count is there for the next refresh. */
const ALLO_TIMEOUT_MS = 4_000;

export async function GET() {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ success: false, error: "Non autorisé" }, { status: 401 });
        }
        const snapshot = await computeSdrPaceFor(session.user.id, new Date(), { alloTimeoutMs: ALLO_TIMEOUT_MS });
        const { pace, time, config } = snapshot;

        return NextResponse.json({
            success: true,
            data: {
                ...pace,
                // Where `callsDone` comes from, so a surprising number can be explained:
                // it is the larger of the Allo count and the CRM count (qualified + dialled).
                sources: {
                    allo: snapshot.alloUsed ? snapshot.alloCalls : null,
                    crm: snapshot.crmCalls,
                    crmQualified: snapshot.actionCalls,
                    crmDialled: snapshot.dialedCalls,
                },
                // The SDR's own quota (HrProfile) when set, else the one shared by every SDR.
                quotaSource: snapshot.quotaSource,
                globalDailyQuota: snapshot.globalDailyQuota,
                isCallingTime: time.isCallingTime,
                forgivenPauseMinutes: Math.round(time.forgivenPauseMinutes),
                config,
            },
        });
    } catch (error) {
        console.error("Error computing SDR pace:", error);
        return NextResponse.json({ success: false, error: "Erreur serveur" }, { status: 500 });
    }
}
