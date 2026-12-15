import { resetAbsenceOnReschedule, loadAbsenceHistory } from "@/lib/meetings/feedbackHistory";
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    errorResponse,
    requireRole,
    withErrorHandler,
    validateRequest,
    NotFoundError,
} from '@/lib/api-utils';
import {
    MEETING_CANCELLATION_REASON_CODES,
    type MeetingCancellationReasonCode,
} from '@/lib/constants/meetingCancellationReasons';
import { actionService } from '@/lib/services/ActionService';
import { ActionValidationError, resolveActionResult } from '@/lib/actions/action-result';
import { resolveLoggableStatus } from '@/lib/services/StatusConfigService';
import type { ActionResult, MeetingConfirmationStatus } from '@prisma/client';
import { z } from 'zod';
import {
    createClientPortalNotification,
    sendRdvRescheduledEmailNotification,
} from '@/lib/notifications';
import { canEmailClientAboutMeeting, meetingEmailSkippedReason } from '@/lib/meetings/clientEmailGate';
import { withScheduledText } from '@/lib/callbacks/note';
import { actorOf, MeetingTransitionError, recordMeetingChange, transitionMeeting } from '@/lib/meetings/lifecycle';

// ============================================
// PATCH /api/actions/[id] - Update callback date (reschedule rappel) or meeting (result + note + cancellationReason + callbackDate)
// ============================================

const meetingResults = ['MEETING_BOOKED', 'MEETING_CANCELLED'] as const;

const updateCallbackSchema = z.object({
    callbackDate: z.union([z.string(), z.date()]).optional().transform((s) => (s ? (typeof s === 'string' ? new Date(s) : s) : undefined)),
    note: z.string().max(2000).optional(),
    result: z.string().optional(),
    cancellationReason: z
        .string()
        .refine((v) => MEETING_CANCELLATION_REASON_CODES.includes(v as MeetingCancellationReasonCode))
        .optional(),
    meetingType: z.enum(['VISIO', 'PHYSIQUE', 'TELEPHONIQUE']).optional(),
    meetingCategory: z.enum(['EXPLORATOIRE', 'BESOIN']).optional().nullable(),
    meetingAddress: z.string().max(500).optional().nullable(),
    meetingJoinUrl: z.string().url('Lien de rejoindre invalide').max(2000).optional().nullable(),
    meetingPhone: z.string().max(50).optional().nullable(),
}).refine(
    (data) => {
        if (!data.meetingType) return true;
        if (data.meetingType === 'VISIO') return !!data.meetingJoinUrl?.trim();
        if (data.meetingType === 'PHYSIQUE') return !!data.meetingAddress?.trim();
        return true;
    },
    { message: 'VISIO requiert un lien de rejoindre ; PHYSIQUE requiert une adresse.', path: ['meetingType'] }
);

export const PATCH = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['SDR', 'BUSINESS_DEVELOPER', 'MANAGER'], request);
    const { id } = await params;
    const data = await validateRequest(request, updateCallbackSchema);

    const action = await prisma.action.findUnique({
        where: { id },
        include: {
            campaign: {
                select: {
                    id: true,
                    missionId: true,
                    mission: { select: { clientId: true, name: true } },
                },
            },
            contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
            company: { select: { name: true } },
        },
    });

    if (!action) {
        throw new NotFoundError('Action introuvable');
    }

    const isMeetingAction = action.result === 'MEETING_BOOKED' || action.result === 'MEETING_CANCELLED';
    const actor = actorOf(session.user);
    // A cancelled RDV is brought back only by the SAS (« Re-confirmer » on the RDV page).
    if (isMeetingAction && data.result === 'MEETING_BOOKED' && action.result === 'MEETING_CANCELLED') {
        return errorResponse('Ce RDV est annulé. Un manager peut le rétablir depuis la page RDV.', 409);
    }
    const cancelling = isMeetingAction && data.result === 'MEETING_CANCELLED' && action.result !== 'MEETING_CANCELLED';
    // Moving an RDV: never to a date already past.
    if (isMeetingAction && data.callbackDate && data.callbackDate.getTime() < Date.now() - 5 * 60 * 1000 && action.callbackDate?.getTime() !== data.callbackDate.getTime()) {
        return errorResponse('Cette date est déjà passée. Choisissez la date à venir du RDV.', 400);
    }

    // Meeting: result + note + cancellationReason (when cancelling) + callbackDate (reschedule); Callback: callbackDate + note
    if (isMeetingAction && data.result !== undefined && !meetingResults.includes(data.result as (typeof meetingResults)[number])) {
        return errorResponse('Statut RDV invalide', 400);
    }
    if (
        data.cancellationReason !== undefined &&
        !MEETING_CANCELLATION_REASON_CODES.includes(data.cancellationReason as MeetingCancellationReasonCode)
    ) {
        return errorResponse('Raison d\'annulation invalide', 400);
    }

    // Access: SDR, BD, Manager can all modify any meeting (remove, reschedule, cancel, absent)
    // No restriction by ownership - everyone has full access to meeting actions.
    // Any other action (callbacks, call outcomes): a manager, its author, or
    // someone who works its mission (assigned or team lead).
    if (!isMeetingAction && session.user.role !== 'MANAGER' && action.sdrId !== session.user.id) {
        const [assignment, lead] = await Promise.all([
            prisma.sDRAssignment.findFirst({
                where: { sdrId: session.user.id, missionId: action.campaign.missionId },
                select: { id: true },
            }),
            prisma.mission.findFirst({
                where: { id: action.campaign.missionId, teamLeadSdrId: session.user.id },
                select: { id: true },
            }),
        ]);
        if (!assignment && !lead) {
            return errorResponse('Accès refusé à cette action', 403);
        }
    }

    const updateData: {
        callbackDate?: Date;
        note?: string;
        result?: (typeof meetingResults)[number] | ActionResult;
        cancellationReason?: string | null;
        meetingType?: string | null;
        meetingCategory?: string | null;
        meetingAddress?: string | null;
        meetingJoinUrl?: string | null;
        meetingPhone?: string | null;
        confirmationStatus?: MeetingConfirmationStatus;
        confirmationUpdatedAt?: Date;
    } = {};
    if (data.callbackDate !== undefined) updateData.callbackDate = data.callbackDate;
    if (data.note !== undefined) updateData.note = data.note;
    // A moved callback keeps its "(Rappel programmé: …)" suffix in step with the date.
    if (!isMeetingAction && data.callbackDate) {
        updateData.note = withScheduledText(data.note !== undefined ? data.note : action.note, data.callbackDate);
    }
    // Cancelling is a status change, made by the lifecycle below (result, SAS status, reason, notifications).
    if (isMeetingAction && data.cancellationReason !== undefined && !cancelling) updateData.cancellationReason = data.cancellationReason;
    if (isMeetingAction && data.meetingType !== undefined) updateData.meetingType = data.meetingType;
    if (isMeetingAction && data.meetingCategory !== undefined) updateData.meetingCategory = data.meetingCategory;
    if (isMeetingAction && data.meetingAddress !== undefined) updateData.meetingAddress = data.meetingAddress;
    if (isMeetingAction && data.meetingJoinUrl !== undefined) updateData.meetingJoinUrl = data.meetingJoinUrl;
    if (isMeetingAction && data.meetingPhone !== undefined) updateData.meetingPhone = data.meetingPhone;

    // Any other action (call/email/linkedin outcome, e.g. re-qualifying a
    // "PROJET_A_SUIVRE" contact to "HORS_CIBLE") can also have its result
    // changed in place, instead of forcing a brand-new action record.
    let resolvedGeneralResult: ActionResult | null = null;
    if (!isMeetingAction && data.result !== undefined) {
        const statusDef = resolveLoggableStatus(data.result);
        if (!statusDef) {
            return errorResponse("Ce statut n'existe plus. Rechargez la page et choisissez-en un autre.", 400);
        }
        const finalNote = data.note !== undefined ? data.note : action.note;
        if (statusDef.requiresNote && !finalNote?.trim()) {
            return errorResponse('Une note est requise pour ce statut', 400);
        }
        try {
            resolvedGeneralResult = resolveActionResult(statusDef.code, statusDef);
        } catch (error) {
            if (error instanceof ActionValidationError) {
                return errorResponse(error.message, 400);
            }
            throw error;
        }
        updateData.result = resolvedGeneralResult;
        // Re-qualified as an RDV: it needs its slot, like any booking, and goes to the SAS.
        if (resolvedGeneralResult === 'MEETING_BOOKED') {
            if (!data.callbackDate || data.callbackDate.getTime() < Date.now() - 5 * 60 * 1000) {
                return errorResponse('Pour un RDV, choisissez sa date à venir : utilisez « RDV pris » sur la fiche du prospect.', 400);
            }
            updateData.confirmationStatus = 'PENDING';
            updateData.confirmationUpdatedAt = new Date();
        }
    }

    if (Object.keys(updateData).length === 0 && !cancelling) {
        return errorResponse('Aucune donnée à mettre à jour', 400);
    }

    if (cancelling) {
        try {
            await transitionMeeting(id, 'CANCELLED', actor, { reason: data.cancellationReason ?? 'other' });
        } catch (err) {
            if (err instanceof MeetingTransitionError) return errorResponse(err.message, err.status);
            throw err;
        }
    }
    if (resolvedGeneralResult === 'MEETING_BOOKED') {
        await recordMeetingChange({ actionId: id, from: null, to: 'BOOKED', actor, reason: 'action requalifiée en RDV', notify: false });
    }

    const updated = await prisma.$transaction(async (tx) => {
        const rec = await tx.action.update({
            where: { id },
            data: updateData,
            include: {
                contact: { select: { id: true, firstName: true, lastName: true, company: { select: { name: true } } } },
                company: { select: { id: true, name: true } },
                campaign: { select: { id: true, name: true, mission: { select: { id: true, name: true } } } },
            },
        });
        if (resolvedGeneralResult && action.contactId) {
            await actionService.applyResultSideEffects(tx, action.contactId, resolvedGeneralResult, updateData.note ?? action.note);
        }
        return rec;
    });

    // Absent RDV moved to a new future date: back to "À venir", absence archived.
    if (isMeetingAction && updateData.callbackDate) {
        await resetAbsenceOnReschedule({
            actionId: id,
            previousCallbackDate: action.callbackDate,
            newCallbackDate: updateData.callbackDate,
        });
    }

    // A booked RDV that moves is news for the client: same email as a new
    // booking, worded as a change and showing the slot it replaces. Silent when
    // the date did not actually move, or when the RDV is cancelled.
    const movedTo = updateData.callbackDate;
    if (
        isMeetingAction &&
        movedTo &&
        (updateData.result ?? action.result) === 'MEETING_BOOKED' &&
        action.callbackDate?.getTime() !== movedTo.getTime()
    ) {
        const clientId = action.campaign?.mission?.clientId;
        if (clientId) {
            // Same pair as the manager-side move: portal notification + email.
            await createClientPortalNotification(clientId, {
                title: 'RDV déplacé',
                message: 'Un rendez-vous de vos missions a été déplacé à une nouvelle date.',
                type: 'info',
                link: '/client/portal/meetings',
            });

            // Only if the client was told about this RDV in the first place:
            // moving a RDV they never received a mail for would announce a
            // change to something they have never seen.
            const confirmation = updateData.confirmationStatus ?? action.confirmationStatus;
            if (canEmailClientAboutMeeting(confirmation)) {
                void sendRdvRescheduledEmailNotification(clientId, {
                    contactFirstName: action.contact?.firstName ?? null,
                    contactLastName: action.contact?.lastName ?? null,
                    companyName: action.contact?.company?.name ?? action.company?.name ?? null,
                    missionName: action.campaign?.mission?.name ?? null,
                    scheduledAt: movedTo,
                    previousScheduledAt: action.callbackDate ?? null,
                    meetingType:
                        ((updateData.meetingType ?? action.meetingType) as
                            | 'VISIO'
                            | 'PHYSIQUE'
                            | 'TELEPHONIQUE'
                            | null) ?? null,
                    meetingJoinUrl: updateData.meetingJoinUrl ?? action.meetingJoinUrl ?? null,
                    meetingAddress: updateData.meetingAddress ?? action.meetingAddress ?? null,
                    meetingPhone: updateData.meetingPhone ?? action.meetingPhone ?? null,
                    interlocuteurId: action.interlocuteurId ?? undefined,
                });
            } else {
                console.info(meetingEmailSkippedReason(action.id, confirmation));
            }
        }
    }

    // A cancelled RDV is told to the client and the SDR by the lifecycle (lib/meetings/lifecycle.ts).

    return successResponse(updated);
});

// ============================================
// DELETE /api/actions/[id] - Delete an action.
// Meetings (booked/cancelled) can be deleted by SDR, BD or Manager, as before.
// Any other action (e.g. a duplicate call/email/linkedin log entry) can only
// be deleted by a Manager, so the base can be cleaned up without opening
// deletion to everyone.
// ============================================

const MEETING_RESULTS_FOR_DELETE = ['MEETING_BOOKED', 'MEETING_CANCELLED'] as const;
const UNDO_WINDOW_MS = 2 * 60 * 1000;

export const DELETE = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['SDR', 'BUSINESS_DEVELOPER', 'MANAGER'], request);
    const { id } = await params;

    const action = await prisma.action.findUnique({
        where: { id },
        include: {
            campaign: { select: { missionId: true } },
        },
    });

    if (!action) {
        throw new NotFoundError('Action introuvable');
    }

    const isMeeting = MEETING_RESULTS_FOR_DELETE.includes(action.result as (typeof MEETING_RESULTS_FOR_DELETE)[number]);
    // « Annuler » right after a save on the calling page: the SDR who logged it
    // may take it back for a short while.
    const isOwnUndo = action.sdrId === session.user.id && Date.now() - action.createdAt.getTime() <= UNDO_WINDOW_MS;
    if (!isMeeting && !isOwnUndo && session.user.role !== 'MANAGER') {
        return errorResponse('Seuls les managers peuvent supprimer cette action', 403);
    }

    // An RDV is never deleted (decision of 14 Dec 2026), except the SDR's own « Annuler »
    // right after booking, before the SAS saw it: otherwise it is cancelled « créé par erreur ».
    if (isMeeting && !(isOwnUndo && action.result === 'MEETING_BOOKED' && action.confirmationStatus === 'PENDING')) {
        if (action.result === 'MEETING_CANCELLED') return new NextResponse(null, { status: 204 });
        try {
            await transitionMeeting(id, 'CANCELLED', actorOf(session.user), { reason: 'by_mistake' });
        } catch (err) {
            if (err instanceof MeetingTransitionError) return errorResponse(err.message, err.status);
            throw err;
        }
        return new NextResponse(null, { status: 204 });
    }

    await prisma.action.delete({ where: { id } });

    return new NextResponse(null, { status: 204 });
});
