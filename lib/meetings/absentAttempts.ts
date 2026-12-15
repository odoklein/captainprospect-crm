import { prisma } from "@/lib/prisma";
import { recordMeetingChange, SYSTEM_ACTOR } from "@/lib/meetings/lifecycle";

/**
 * An absent RDV is called back at most ABSENT_MAX_ATTEMPTS times. Past that,
 * with no new RDV booked, the absence is retired as "hors scope" on its own,
 * exactly as if a manager had done it from the absences page: it leaves the
 * SDR's absence board, the priority queue and the client's "à replacer" count.
 *
 * Counted from the moment the absence was reported (the feedback row), on the
 * same prospect and mission, so the confirmation calls made before the missed
 * slot never count. A rebooked absence resets its feedback (see absentRebook.ts),
 * so a second absence starts a fresh count.
 */
export const ABSENT_MAX_ATTEMPTS = 5;

export const ABSENT_CAP_REASON = `${ABSENT_MAX_ATTEMPTS} appels sans nouveau RDV : retiré automatiquement`;

export async function retireAbsenceIfCapped(input: {
    contactId?: string | null;
    companyId?: string | null;
    campaignId: string;
}): Promise<number> {
    if (!input.contactId && !input.companyId) return 0;

    const campaign = await prisma.campaign.findUnique({
        where: { id: input.campaignId },
        select: { missionId: true },
    });
    if (!campaign) return 0;

    const prospect = input.contactId
        ? { contactId: input.contactId }
        : { companyId: input.companyId!, contactId: null };

    const open = await prisma.action.findMany({
        where: {
            ...prospect,
            result: "MEETING_BOOKED",
            campaign: { is: { missionId: campaign.missionId } },
            meetingFeedback: { is: { outcome: "NO_SHOW", outOfScopeAt: null } },
        },
        select: { id: true, meetingFeedback: { select: { createdAt: true } } },
    });

    let retired = 0;
    for (const absence of open) {
        const since = absence.meetingFeedback?.createdAt;
        if (!since) continue;
        const attempts = await prisma.action.count({
            where: {
                ...prospect,
                id: { not: absence.id },
                channel: "CALL",
                createdAt: { gt: since },
                campaign: { is: { missionId: campaign.missionId } },
            },
        });
        if (attempts < ABSENT_MAX_ATTEMPTS) continue;

        const updated = await prisma.meetingFeedback.updateMany({
            where: { actionId: absence.id, outOfScopeAt: null },
            data: {
                outOfScopeAt: new Date(),
                outOfScopeReason: ABSENT_CAP_REASON,
                outOfScopeById: null,
                standByAt: null,
                standByReason: null,
                standById: null,
            },
        });
        retired += updated.count;
        if (updated.count) await recordMeetingChange({ actionId: absence.id, from: "NO_SHOW", to: "CLOSED", actor: SYSTEM_ACTOR, reason: ABSENT_CAP_REASON, notify: false });
    }
    return retired;
}
