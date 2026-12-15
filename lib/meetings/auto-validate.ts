// ============================================
// AUTO-VALIDATION — an RDV the SAS has not looked at is validated on its own.
//
// Rule (decision of 14 Dec 2026): 24 h after it was booked, or 2 h before its
// slot if that comes first. Runs as a scheduled job (lib/jobs/meeting-jobs.ts
// and /api/cron/meeting-auto-validate), no longer when a manager opens the
// RDV page.
//
// A pending RDV whose slot is already over (an import, an old row) is
// validated silently: telling the client today about a meeting that already
// happened would only confuse them.
// ============================================

import { prisma } from "@/lib/prisma";
import { legacyWriteFor } from "./status";
import { recordMeetingChange, SYSTEM_ACTOR } from "./lifecycle";

export const AUTO_VALIDATE_AFTER_MS = 24 * 60 * 60 * 1000;
export const AUTO_VALIDATE_BEFORE_SLOT_MS = 2 * 60 * 60 * 1000;

export async function autoValidateMeetings(now: Date = new Date(), limit = 200): Promise<{ validated: number; silent: number }> {
    const due = await prisma.action.findMany({
        where: {
            result: "MEETING_BOOKED",
            confirmationStatus: "PENDING",
            OR: [
                { createdAt: { lt: new Date(now.getTime() - AUTO_VALIDATE_AFTER_MS) } },
                { callbackDate: { lt: new Date(now.getTime() + AUTO_VALIDATE_BEFORE_SLOT_MS) } },
            ],
        },
        select: { id: true, callbackDate: true, confirmedAt: true, confirmedById: true, cancellationReason: true },
        orderBy: { createdAt: "asc" },
        take: limit,
    });

    let validated = 0;
    let silent = 0;
    for (const m of due) {
        const write = legacyWriteFor("CONFIRMED", m, { actorId: null, now });
        // Claim: only one run validates a given RDV, even if two schedulers fire together.
        const claimed = await prisma.action.updateMany({
            where: { id: m.id, result: "MEETING_BOOKED", confirmationStatus: "PENDING" },
            data: write,
        });
        if (claimed.count !== 1) continue;
        const past = m.callbackDate !== null && m.callbackDate.getTime() < now.getTime();
        await recordMeetingChange({
            actionId: m.id,
            from: "BOOKED",
            to: "CONFIRMED",
            actor: SYSTEM_ACTOR,
            reason: past ? "validation automatique (créneau passé, client non prévenu)" : "validation automatique",
            notify: !past,
        });
        validated++;
        if (past) silent++;
    }
    return { validated, silent };
}
