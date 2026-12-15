import { resetAbsenceOnReschedule, loadAbsenceHistory } from "@/lib/meetings/feedbackHistory";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  successResponse,
  errorResponse,
  requireRole,
  withErrorHandler,
  validateRequest,
  NotFoundError,
} from "@/lib/api-utils";
import { z } from "zod";
import { detectMeetingCategoryFromNote } from "@/lib/services/ActionService";
import {
  createClientPortalNotification,
  sendRdvRescheduledEmailNotification,
} from "@/lib/notifications";
import { canEmailClientAboutMeeting, meetingEmailSkippedReason } from "@/lib/meetings/clientEmailGate";
import { emailClientOfAbsence } from "@/lib/meetings/absenceClientEmail";
import { meetingStatusOf, type MeetingStatus } from "@/lib/meetings/status";
import { actorOf, currentMeetingStatus, MeetingTransitionError, recordMeetingChange, transitionMeeting } from "@/lib/meetings/lifecycle";

/** The status the SAS buttons ask for, from the fields this route has always received. */
function requestedStatus(
  before: MeetingStatus | null,
  body: { result?: string; confirmationStatus?: string },
): Exclude<MeetingStatus, "HELD" | "NO_SHOW" | "CLOSED"> | "INVALID" | null {
  if (body.result === "MEETING_CANCELLED") return "CANCELLED";
  if (body.confirmationStatus === "CANCELLED") return before === "BOOKED" ? "REFUSED" : "CANCELLED";
  if (body.confirmationStatus === "PENDING") return before === "BOOKED" ? null : "INVALID";
  const validatedNow = before === "CONFIRMED" || before === "HELD" || before === "NO_SHOW" || before === "CLOSED";
  if (body.confirmationStatus === "CONFIRMED" || body.result === "MEETING_BOOKED") return validatedNow ? null : "CONFIRMED";
  return null;
}

const updateSchema = z.object({
  note: z.string().optional(),
  managerNote: z.string().optional(),
  callbackDate: z.string().datetime().optional(),
  meetingType: z.enum(["VISIO", "PHYSIQUE", "TELEPHONIQUE"]).optional(),
  meetingCategory: z.enum(["EXPLORATOIRE", "BESOIN"]).nullable().optional(),
  result: z.enum(["MEETING_BOOKED", "MEETING_CANCELLED"]).optional(),
  confirmationStatus: z.enum(["PENDING", "CONFIRMED", "CANCELLED"]).optional(),
  sdrId: z.string().cuid().optional(),
  // Keep this permissive: some imported legacy contacts may not use CUID format.
  contactId: z.string().min(1).optional().nullable(),
  meetingAddress: z.string().optional(),
  meetingJoinUrl: z.string().optional(),
  meetingPhone: z.string().optional(),
  channel: z.enum(["CALL", "EMAIL", "LINKEDIN"]).optional(),
  cancellationReason: z.string().nullable().optional(),
  feedbackOutcome: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE", "NO_SHOW"]).optional(),
  feedbackRecontact: z.enum(["YES", "NO", "MAYBE"]).optional(),
  feedbackNote: z.string().optional(),
  rdvFiche: z.record(z.string(), z.any()).nullable().optional(),
  interlocuteurId: z.string().cuid().nullable().optional(),
  callRecordingUrl: z.string().nullable().optional(),
  callSummary: z.string().nullable().optional(),
  callTranscription: z.string().nullable().optional(),
});

export const PUT = withErrorHandler(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;
    const body = await validateRequest(request, updateSchema);

    const action = await prisma.action.findUnique({ where: { id }, include: { meetingFeedback: { select: { outcome: true, outOfScopeAt: true } } } });
    if (!action) throw new NotFoundError("RDV introuvable");
    const actor = actorOf(session.user);
    const statusBefore = meetingStatusOf(action);
    const target = requestedStatus(statusBefore, body);
    if (target === "INVALID") return errorResponse("Un RDV validé ne repasse pas en attente.", 400);
    if (body.callbackDate !== undefined && new Date(body.callbackDate).getTime() < Date.now() - 5 * 60 * 1000 && action.callbackDate?.toISOString() !== body.callbackDate) {
      return errorResponse("Cette date est déjà passée. Choisissez la date à venir du RDV.", 400);
    }

    const previousCallbackDate = action.callbackDate;
    const actionUpdate: Record<string, unknown> = {};
    if (body.note !== undefined) actionUpdate.note = body.note;
    // Backward compatibility: accept managerNote payloads from UI and store in note.
    if (body.managerNote !== undefined) actionUpdate.note = body.managerNote;
    if (body.contactId !== undefined) actionUpdate.contactId = body.contactId;
    if (body.callbackDate !== undefined) actionUpdate.callbackDate = new Date(body.callbackDate);
    if (body.meetingType !== undefined) actionUpdate.meetingType = body.meetingType;
    // result and confirmationStatus are not written here: they are a status change (below).
    if (body.sdrId !== undefined) actionUpdate.sdrId = body.sdrId;
    if (body.meetingAddress !== undefined) actionUpdate.meetingAddress = body.meetingAddress;
    if (body.meetingJoinUrl !== undefined) actionUpdate.meetingJoinUrl = body.meetingJoinUrl;
    if (body.meetingPhone !== undefined) actionUpdate.meetingPhone = body.meetingPhone;
    if (body.channel !== undefined) actionUpdate.channel = body.channel;
    if (body.cancellationReason !== undefined && !target) actionUpdate.cancellationReason = body.cancellationReason;
    if (body.rdvFiche !== undefined) {
      actionUpdate.rdvFiche = body.rdvFiche;
      actionUpdate.rdvFicheUpdatedAt = new Date();
    }
    if (body.interlocuteurId !== undefined) actionUpdate.interlocuteurId = body.interlocuteurId;
    if (body.callRecordingUrl !== undefined) actionUpdate.callRecordingUrl = body.callRecordingUrl;
    if (body.callSummary !== undefined) actionUpdate.callSummary = body.callSummary;
    if (body.callTranscription !== undefined) actionUpdate.callTranscription = body.callTranscription;
    if (body.meetingCategory !== undefined) {
      actionUpdate.meetingCategory = body.meetingCategory;
    } else if (body.note !== undefined && !action.meetingCategory) {
      const detected = detectMeetingCategoryFromNote(body.note);
      if (detected) actionUpdate.meetingCategory = detected;
    }

    if (Object.keys(actionUpdate).length > 0) await prisma.action.update({ where: { id }, data: actionUpdate });

    // Valider, refuser, annuler, rétablir: one status change, logged and notified by the lifecycle.
    if (target) {
      try {
        await transitionMeeting(id, target, actor, { reason: body.cancellationReason ?? null, note: body.note ?? null });
      } catch (err) {
        if (err instanceof MeetingTransitionError) return errorResponse(err.message, err.status);
        throw err;
      }
    }

    const updated = await prisma.action.findUniqueOrThrow({
      where: { id },
      include: {
        contact: { include: { company: true } },
        sdr: { select: { id: true, name: true, email: true } },
        campaign: { include: { mission: { include: { client: true } } } },
        meetingFeedback: true,
        interlocuteur: { select: { id: true, firstName: true, lastName: true, title: true } },
      },
    });

    // Absent RDV moved to a new future date: back to "À venir", absence archived.
    if (body.callbackDate !== undefined) {
      const reset = await resetAbsenceOnReschedule({
        actionId: id,
        previousCallbackDate,
        newCallbackDate: updated.callbackDate,
        replacedById: session.user.id,
      });
      if (reset) (updated as { meetingFeedback: unknown }).meetingFeedback = null;
    }

    // Date moved: tell the client, so they are not left with the old slot in
    // their calendar. Only for real meetings, and only when the date actually
    // changed (saving the fiche without touching the date sends nothing).
    const newCallbackDate = updated.callbackDate;
    const dateChanged =
        body.callbackDate !== undefined &&
        newCallbackDate instanceof Date &&
        previousCallbackDate?.getTime() !== newCallbackDate.getTime();

    if (dateChanged && updated.result === "MEETING_BOOKED") {
        const clientId = updated.campaign?.mission?.clientId;
        if (clientId) {
            await createClientPortalNotification(clientId, {
                title: "RDV déplacé",
                message: `Le rendez-vous avec ${updated.contact?.firstName ?? "le contact"} ${updated.contact?.lastName ?? ""}`.trim()
                    + " a été déplacé à une nouvelle date.",
                type: "info",
                link: "/client/portal/meetings",
            });

            // Same rule as a new booking: nothing leaves by mail while the RDV
            // is still unconfirmed — the client has heard nothing about it yet.
            if (canEmailClientAboutMeeting(updated.confirmationStatus)) {
                void sendRdvRescheduledEmailNotification(clientId, {
                    contactFirstName: updated.contact?.firstName ?? null,
                    contactLastName: updated.contact?.lastName ?? null,
                    companyName: updated.contact?.company?.name ?? null,
                    missionName: updated.campaign?.mission?.name ?? null,
                    scheduledAt: newCallbackDate,
                    previousScheduledAt: previousCallbackDate ?? null,
                    meetingChannel: (updated.channel as any) ?? "CALL",
                    meetingType: (updated.meetingType as any) ?? null,
                    meetingJoinUrl: updated.meetingJoinUrl ?? null,
                    meetingAddress: updated.meetingAddress ?? null,
                    meetingPhone: updated.meetingPhone ?? null,
                    interlocuteurId:
                        updated.interlocuteur?.id ?? (updated as any).interlocuteurId ?? undefined,
                });
            } else {
                console.info(meetingEmailSkippedReason(updated.id, updated.confirmationStatus));
            }
        }
    }

    // Cancelled and validated RDVs are told to the client by the lifecycle (lib/meetings/lifecycle.ts).

    if (
      body.feedbackOutcome !== undefined ||
      body.feedbackRecontact !== undefined ||
      body.feedbackNote !== undefined
    ) {
      const previousFeedback = await prisma.meetingFeedback.findUnique({ where: { actionId: id }, select: { outcome: true } });
      const beforeFeedback = await currentMeetingStatus(id);
      await prisma.meetingFeedback.upsert({
        where: { actionId: id },
        create: {
          actionId: id,
          outcome: (body.feedbackOutcome as any) ?? "NEUTRAL",
          recontactRequested: (body.feedbackRecontact as any) ?? "NO",
          clientNote: body.feedbackNote ?? null,
          source: "MANAGER",
          reportedById: session.user.id,
        },
        update: {
          ...(body.feedbackOutcome !== undefined && { outcome: body.feedbackOutcome as any }),
          ...(body.feedbackRecontact !== undefined && { recontactRequested: body.feedbackRecontact as any }),
          ...(body.feedbackNote !== undefined && { clientNote: body.feedbackNote }),
          source: "MANAGER",
          reportedById: session.user.id,
        },
      });
      if (body.feedbackOutcome === "NO_SHOW" && previousFeedback?.outcome !== "NO_SHOW") {
        void emailClientOfAbsence(id);
      }
      await recordMeetingChange({ actionId: id, from: beforeFeedback, to: await currentMeetingStatus(id), actor, reason: "retour saisi par le manager" });
    }

    return successResponse(updated);
  }
);

export const DELETE = withErrorHandler(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;

    const action = await prisma.action.findUnique({ where: { id }, select: { id: true } });
    if (!action) throw new NotFoundError("RDV introuvable");

    // Nobody deletes an RDV (decision of 14 Dec 2026): it is cancelled as « créé par erreur »,
    // so the history, the counts and the invoices that already used it still add up.
    try {
      await transitionMeeting(id, "CANCELLED", actorOf(session.user), { reason: "by_mistake" });
    } catch (err) {
      if (err instanceof MeetingTransitionError) return errorResponse(err.message, err.status);
      throw err;
    }
    return successResponse({ deleted: false, cancelled: true });
  }
);
