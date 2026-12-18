import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    requireRole,
    withErrorHandler,
    NotFoundError,
    AuthError,
    ValidationError,
} from '@/lib/api-utils';
import {
    notifyManagersClientSignal,
    notifyManagersClientFeedback,
} from '@/lib/notifications';
import {
    hasMeetingStarted,
    isNoShowReportWindowOpen,
    NO_SHOW_NOT_YET_MESSAGE,
    NO_SHOW_WINDOW_CLOSED_MESSAGE,
} from '@/lib/meetings/noShowWindow';
import { notifySdrOfAbsence } from '@/lib/meetings/absenceSdrAlert';
import { emailClientOfAbsence } from '@/lib/meetings/absenceClientEmail';
import { actorOf, currentMeetingStatus, recordMeetingChange } from '@/lib/meetings/lifecycle';
import { assertPortalMeetingAccess, portalFeedbackSource } from '@/lib/client-portal/meeting-access.server';

export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['CLIENT'], request);
    const { id: actionId } = await params;

    const action = await prisma.action.findUnique({
        where: { id: actionId },
        include: {
            campaign: {
                include: {
                    mission: {
                        include: { client: { include: { users: { select: { id: true } } } } },
                    },
                },
            },
        },
    });

    if (!action) throw new NotFoundError('Action not found');

    if (action.confirmationStatus !== 'CONFIRMED') {
        throw new AuthError("Ce rendez-vous n'est pas encore confirmé", 403);
    }

    const clientUserIds = action.campaign.mission.client.users.map((u) => u.id);
    if (!clientUserIds.includes(session.user.id)) {
        throw new AuthError('Not authorized to access feedback for this meeting', 403);
    }

    const feedback = await prisma.meetingFeedback.findUnique({
        where: { actionId },
    });

    return successResponse(feedback);
});

export const POST = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    // The client admin and the commercial the RDV is assigned to give feedback the same way.
    const session = await requireRole(['CLIENT', 'COMMERCIAL'], request);
    const { id: actionId } = await params;
    const body = await request.json();

    const { outcome, recontactRequested, clientNote } = body;

    if (!outcome) {
        throw new NotFoundError('outcome is required');
    }

    const validOutcomes = ['POSITIVE', 'NEUTRAL', 'NEGATIVE', 'NO_SHOW'];
    const validRecontact = ['YES', 'NO', 'MAYBE'];

    if (!validOutcomes.includes(outcome)) {
        throw new NotFoundError('Invalid outcome value');
    }
    const recontact = recontactRequested ?? 'NO';
    if (!validRecontact.includes(recontact)) {
        throw new NotFoundError('Invalid recontactRequested value');
    }

    const action = await prisma.action.findUnique({
        where: { id: actionId },
        include: {
            campaign: {
                include: {
                    mission: {
                        include: { client: { include: { users: { select: { id: true } } } } },
                    },
                },
            },
        },
    });

    if (!action) throw new NotFoundError('Action not found');

    if (action.confirmationStatus !== 'CONFIRMED') {
        throw new AuthError("Ce rendez-vous n'est pas encore confirmé", 403);
    }

    const clientUserIds = action.campaign.mission.client.users.map((u) => u.id);
    await assertPortalMeetingAccess(session.user, action, clientUserIds, 'Non autorisé à donner un avis sur ce rendez-vous');
    const source = portalFeedbackSource(session.user.role);

    if (outcome === 'NO_SHOW' && !hasMeetingStarted(action.callbackDate)) {
        throw new ValidationError(NO_SHOW_NOT_YET_MESSAGE);
    }
    if (outcome === 'NO_SHOW' && !isNoShowReportWindowOpen(action.callbackDate)) {
        throw new AuthError(NO_SHOW_WINDOW_CLOSED_MESSAGE, 403);
    }

    const previous = await prisma.meetingFeedback.findUnique({ where: { actionId }, select: { outcome: true } });
    const statusBefore = await currentMeetingStatus(actionId);

    const feedback = await prisma.meetingFeedback.upsert({
        where: { actionId },
        create: {
            actionId,
            outcome,
            recontactRequested: recontact,
            clientNote: clientNote || null,
            source,
            reportedById: session.user.id,
        },
        update: {
            outcome,
            recontactRequested: recontact,
            clientNote: clientNote || null,
            source,
            reportedById: session.user.id,
        },
    });
    await recordMeetingChange({ actionId, from: statusBefore, to: await currentMeetingStatus(actionId), actor: actorOf(session.user), reason: session.user.role === 'COMMERCIAL' ? 'retour du commercial' : 'retour du client' });

    const contact = await prisma.action.findUnique({
        where: { id: actionId },
        select: {
            callbackDate: true,
            contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
            campaign: { select: { mission: { select: { name: true, client: { select: { name: true } } } } } },
        },
    });
    if (contact) {
        const contactName = [contact.contact?.firstName, contact.contact?.lastName].filter(Boolean).join(" ") || "Contact";
        const companyName = contact.contact?.company?.name ?? "Entreprise";
        const clientName = contact.campaign.mission.client.name;
        const alertData = {
            clientName,
            contactName,
            companyName,
            missionName: contact.campaign.mission.name,
            meetingDate: contact.callbackDate?.toISOString() ?? null,
        };
        if (outcome === "NO_SHOW") {
            notifyManagersClientSignal({ ...alertData, outcome, recontact, clientNote: clientNote || null }).catch(() => {});
            void notifySdrOfAbsence(actionId, recontact, session.user.role === "COMMERCIAL" ? "commercial" : "client");
            if (previous?.outcome !== 'NO_SHOW') void emailClientOfAbsence(actionId);
        } else {
            notifyManagersClientFeedback({ ...alertData, outcome, clientNote: clientNote || null }).catch(() => {});
        }
    }

    return successResponse(feedback);
});
