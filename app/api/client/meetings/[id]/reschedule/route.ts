import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
    successResponse,
    withErrorHandler,
    requireRole,
    NotFoundError,
    AuthError,
    errorResponse,
} from "@/lib/api-utils";
import { resetFeedbackOnReschedule } from "@/lib/meetings/feedbackHistory";
import { assertPortalMeetingAccess, notifySdrOfReschedule } from "@/lib/client-portal/meeting-access.server";
import { notifyManagersClientReschedule } from "@/lib/notifications";

export const POST = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    // The client admin and the commercial the RDV is assigned to move it the same way.
    const session = await requireRole(["CLIENT", "COMMERCIAL"], request);
    const { id: actionId } = await params;

    const body = await request.json().catch(() => ({}));
    const { newDate, reason } = body as { newDate?: string; reason?: string | null };

    if (!newDate) {
        return errorResponse("newDate is required", 400);
    }

    const parsed = new Date(newDate);
    if (Number.isNaN(parsed.getTime())) {
        return errorResponse("newDate is invalid", 400);
    }

    // Load action and verify it belongs to the current client's company
    const action = await prisma.action.findUnique({
        where: { id: actionId },
        include: {
            campaign: {
                include: {
                    mission: {
                        include: {
                            client: {
                                include: { users: { select: { id: true } } },
                            },
                        },
                    },
                },
            },
        },
    });

    if (!action) {
        throw new NotFoundError("Action introuvable");
    }

    if (action.confirmationStatus !== "CONFIRMED") {
        throw new AuthError("Ce rendez-vous n'est pas encore confirmé", 403);
    }

    const client = action.campaign.mission.client;
    if (!client) {
        throw new NotFoundError("Client introuvable pour ce rendez-vous");
    }

    const clientUserIds = client.users.map((u) => u.id);
    await assertPortalMeetingAccess(session.user, action, clientUserIds, "Non autorisé à replanifier ce rendez-vous");

    if (action.result !== "MEETING_BOOKED") {
        return errorResponse("Ce rendez-vous est annulé", 400);
    }
    if (parsed.getTime() <= Date.now()) {
        return errorResponse("Choisissez une date à venir", 400);
    }

    // Just update callbackDate; we keep result = MEETING_BOOKED
    // Optionally append the client's reason to the note for internal context
    let nextNote = action.note ?? null;
    if (reason && String(reason).trim()) {
        const tag = `[${session.user.role === "COMMERCIAL" ? "Commercial" : "Client"} demande report] ${String(reason).trim()}`;
        nextNote = nextNote ? `${nextNote}\n${tag}` : tag;
    }

    const oldCallbackDate = action.callbackDate?.toISOString() ?? null;

    const updated = await prisma.action.update({
        where: { id: actionId },
        data: {
            callbackDate: parsed,
            note: nextNote ?? undefined,
        },
        include: {
            contact: {
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    company: { select: { name: true } },
                },
            },
            campaign: {
                select: {
                    id: true,
                    name: true,
                    mission: { select: { id: true, name: true, client: { select: { name: true } } } },
                },
            },
        },
    });

    // RDV moved to a new date: the feedback given on the old date (absence or
    // avis) is archived, and a new one is asked once the new date has passed.
    const feedbackReset = await resetFeedbackOnReschedule({
        actionId,
        previousCallbackDate: action.callbackDate,
        newCallbackDate: parsed,
        replacedById: session.user.id,
    });

    const contactName = [updated.contact?.firstName, updated.contact?.lastName].filter(Boolean).join(" ") || "Contact";
    const companyName = updated.contact?.company?.name ?? "Entreprise";
    notifyManagersClientReschedule({
        clientName: updated.campaign.mission.client.name,
        contactName,
        companyName,
        missionName: updated.campaign.mission.name,
        meetingDate: oldCallbackDate,
        newDate: parsed.toISOString(),
        reason: reason ?? null,
    }).catch(() => {});
    const fmt = (d: Date | null) => d?.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }) ?? null;
    const from = fmt(action.callbackDate);
    void notifySdrOfReschedule(actionId, {
        title: `RDV déplacé : ${contactName}`,
        message: `${companyName}${from ? `, du ${from}` : ""} au ${fmt(parsed)}${session.user.role === "COMMERCIAL" ? ", par le commercial" : ", par le client"}`,
    });

    return successResponse(feedbackReset ? { ...updated, meetingFeedback: null } : updated);
});

