import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/api-utils";
import { createNotification } from "@/lib/notifications";

/**
 * Who may act on a RDV from the portal (feedback, new date, cancellation):
 *  - CLIENT: a user of the client the mission belongs to;
 *  - COMMERCIAL: the commercial the RDV is assigned to, at that same client.
 * Both use the same routes (/api/client/meetings/[id]/...) and the same screens.
 */
export interface PortalMeetingActor {
    id: string;
    role: string;
    interlocuteurId?: string | null;
}

export async function assertPortalMeetingAccess(
    user: PortalMeetingActor,
    action: { interlocuteurId: string | null; campaign: { mission: { clientId: string | null } } },
    clientUserIds: string[],
    refusal = "Non autorisé pour ce rendez-vous",
): Promise<void> {
    if (user.role === "CLIENT") {
        if (!clientUserIds.includes(user.id)) throw new AuthError(refusal, 403);
        return;
    }
    if (user.role === "COMMERCIAL") {
        if (!user.interlocuteurId) throw new AuthError("Profil commercial introuvable", 403);
        const interlocuteur = await prisma.clientInterlocuteur.findUnique({
            where: { id: user.interlocuteurId },
            select: { clientId: true },
        });
        if (!interlocuteur || interlocuteur.clientId !== action.campaign.mission.clientId) throw new AuthError(refusal, 403);
        if (action.interlocuteurId !== user.interlocuteurId) throw new AuthError("Ce rendez-vous est attribué à un autre commercial", 403);
        return;
    }
    throw new AuthError(refusal, 403);
}

/** Feedback source for the portal role. */
export const portalFeedbackSource = (role: string) => (role === "COMMERCIAL" ? "PORTAL_COMMERCIAL" : "PORTAL_CLIENT") as "PORTAL_COMMERCIAL" | "PORTAL_CLIENT";

/** Tells the SDR who booked the RDV that it moved (in-app). Never throws. */
export async function notifySdrOfReschedule(actionId: string, text: { title: string; message: string }): Promise<void> {
    try {
        const action = await prisma.action.findUnique({ where: { id: actionId }, select: { sdrId: true } });
        if (!action?.sdrId) return;
        await createNotification({ userId: action.sdrId, title: text.title, message: text.message, type: "info", link: "/sdr/meetings" });
    } catch (err) {
        console.warn("[meeting-access] SDR not told of the new date:", err);
    }
}
