import { prisma } from "@/lib/prisma";
import { sendRdvAbsentEmailNotification } from "@/lib/notifications";
import { canEmailClientAboutMeeting } from "@/lib/meetings/clientEmailGate";

/**
 * TC-0137. Tells the client (and the commercial the RDV was booked for) that the
 * prospect's absence was recorded and that the team is calling them back.
 *
 * Call it only when an absence is newly recorded (the previous outcome was not
 * NO_SHOW), from every route that can flag one: client portal, commercial portal
 * and manager. Same rules as the other RDV mails: confirmed RDV only, and the
 * per-client opt-out is honoured by sendNewRdvEmailNotification. Never throws.
 */
export async function emailClientOfAbsence(actionId: string): Promise<void> {
    try {
        const action = await prisma.action.findUnique({
            where: { id: actionId },
            select: {
                result: true,
                confirmationStatus: true,
                callbackDate: true,
                channel: true,
                meetingType: true,
                interlocuteurId: true,
                contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
                company: { select: { name: true } },
                campaign: { select: { mission: { select: { name: true, clientId: true } } } },
            },
        });
        if (!action || action.result !== "MEETING_BOOKED") return;
        const clientId = action.campaign?.mission?.clientId;
        if (!clientId) return;
        if (!canEmailClientAboutMeeting(action.confirmationStatus)) return;

        await sendRdvAbsentEmailNotification(clientId, {
            contactFirstName: action.contact?.firstName ?? null,
            contactLastName: action.contact?.lastName ?? null,
            companyName: action.contact?.company?.name ?? action.company?.name ?? null,
            missionName: action.campaign?.mission?.name ?? null,
            scheduledAt: action.callbackDate,
            meetingChannel: action.channel === "CALL" || action.channel === "EMAIL" || action.channel === "LINKEDIN" ? action.channel : "CALL",
            meetingType: (action.meetingType as "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null) ?? null,
            interlocuteurId: action.interlocuteurId ?? undefined,
        });
    } catch (err) {
        console.warn(`[absenceClientEmail] client not mailed for ${actionId}:`, err);
    }
}
