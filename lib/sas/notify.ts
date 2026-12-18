// ============================================
// SAS NOTIFICATIONS — what leaves once a person has decided.
//
//   notifyClientOfConfirmedMeeting   the meeting sheet to the client (portal + email),
//                                    same messages as a manual confirmation in /manager/rdv
//   notifySdrOfDecision              in-app note to the SDR who booked it
//   notifyManagersOfCompletion       in-app note to the chefs de mission: a « à compléter » is done
//   notifyManagersOfAppeal           in-app note to the chefs de mission
//
// Fire-and-forget: errors are logged, never thrown, so a decision is never lost
// because a mail failed. Nothing here is sent without a person's decision.
// ============================================

import { prisma } from "@/lib/prisma";
import {
    createClientPortalNotification,
    createNotification,
    notifyAllManagers,
    sendNewRdvEmailNotification,
} from "@/lib/notifications";
import { canEmailClientAboutMeeting, meetingEmailSkippedReason } from "@/lib/meetings/clientEmailGate";
import { VERDICT_LABELS, type SasVerdictValue } from "./rules";

type MeetingFormat = "VISIO" | "PHYSIQUE" | "TELEPHONIQUE";

export async function notifyClientOfConfirmedMeeting(actionId: string): Promise<void> {
    try {
        const m = await prisma.action.findUnique({
            where: { id: actionId },
            select: {
                id: true,
                result: true,
                confirmationStatus: true,
                callbackDate: true,
                channel: true,
                meetingType: true,
                meetingJoinUrl: true,
                meetingAddress: true,
                meetingPhone: true,
                interlocuteurId: true,
                contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
                company: { select: { name: true } },
                campaign: { select: { mission: { select: { name: true, clientId: true } } } },
            },
        });
        if (!m || m.result !== "MEETING_BOOKED") return;
        const clientId = m.campaign?.mission?.clientId;
        if (!clientId) return;
        if (!canEmailClientAboutMeeting(m.confirmationStatus)) {
            console.info(meetingEmailSkippedReason(m.id, m.confirmationStatus));
            return;
        }
        await createClientPortalNotification(clientId, {
            title: "Nouveau RDV confirmé",
            message: "Un rendez-vous a été confirmé pour une de vos missions.",
            type: "success",
            link: "/client/portal/meetings",
        });
        await sendNewRdvEmailNotification(clientId, {
            contactFirstName: m.contact?.firstName ?? null,
            contactLastName: m.contact?.lastName ?? null,
            companyName: m.company?.name ?? m.contact?.company?.name ?? null,
            missionName: m.campaign?.mission?.name ?? null,
            scheduledAt: m.callbackDate ?? null,
            meetingChannel: m.channel ?? "CALL",
            meetingType: (m.meetingType as MeetingFormat | null) ?? null,
            meetingJoinUrl: m.meetingJoinUrl ?? null,
            meetingAddress: m.meetingAddress ?? null,
            meetingPhone: m.meetingPhone ?? null,
            interlocuteurId: m.interlocuteurId ?? undefined,
        });
    } catch (err) {
        console.error("[sas] client notification failed", err);
    }
}

export async function notifySdrOfDecision(input: { sdrId: string; verdict: SasVerdictValue; round: number; who: string }): Promise<void> {
    const { sdrId, verdict, round, who } = input;
    await createNotification({
        userId: sdrId,
        title: round === 2 ? `Seconde écoute : ${VERDICT_LABELS[verdict].toLowerCase()}` : `Sas : ${VERDICT_LABELS[verdict].toLowerCase()}`,
        message:
            verdict === "VALIDATED"
                ? `Votre RDV avec ${who} est validé.`
                : verdict === "TO_COMPLETE"
                    ? `Votre RDV avec ${who} est à compléter : vous avez un jour ouvré.`
                    : `Votre RDV avec ${who} n'est pas validé. Le motif, l'extrait et un conseil vous attendent.`,
        type: verdict === "VALIDATED" ? "success" : verdict === "TO_COMPLETE" ? "warning" : "info",
        link: "/sdr/meetings",
    });
}

export async function notifyManagersOfCompletion(who: string): Promise<void> {
    await notifyAllManagers({
        title: "RDV complété par le SDR",
        message: `Le RDV avec ${who} est complété : il est de retour en tête du sas.`,
        type: "info",
        link: "/manager/rdv",
    });
}

export async function notifyManagersOfAppeal(who: string): Promise<void> {
    await notifyAllManagers({
        title: "Seconde écoute demandée",
        message: `Un SDR demande une seconde écoute du RDV avec ${who}. À faire en deux jours ouvrés, par une autre personne que la première.`,
        type: "info",
        link: "/manager/rdv",
    });
}
