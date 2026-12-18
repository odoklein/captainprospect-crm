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
  sendNewRdvEmailNotification,
  sendRdvRescheduledEmailNotification,
  sendRdvCancelledEmailNotification,
} from "@/lib/notifications";
import { canEmailClientAboutMeeting, meetingEmailSkippedReason } from "@/lib/meetings/clientEmailGate";
import { emailClientOfAbsence } from "@/lib/meetings/absenceClientEmail";
import { signedGrilleRequired } from "@/lib/grille/enforce";
import { standingReview } from "@/lib/sas/rules";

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

    const action = await prisma.action.findUnique({ where: { id } });
    if (!action) throw new NotFoundError("RDV introuvable");

    // Proof instance: a meeting is confirmed only by a « validé » at the sas
    // (POST /api/sas/meetings/[id]/review), never by flipping the status here;
    // and a pending one is turned down there too, so the SDR gets the reason.
    if (body.confirmationStatus !== undefined && body.confirmationStatus !== action.confirmationStatus && (await signedGrilleRequired())) {
      if (body.confirmationStatus === "CONFIRMED") {
        const reviews = await prisma.sasReview.findMany({ where: { actionId: id }, select: { round: true, attempt: true, verdict: true } });
        if (standingReview(reviews)?.verdict !== "VALIDATED") {
          return errorResponse("Ce RDV se confirme au sas : écoutez l'appel et jugez chaque critère de la grille.", 409);
        }
      }
      if (body.confirmationStatus === "CANCELLED" && action.confirmationStatus === "PENDING") {
        return errorResponse("Ce RDV attend le sas : décidez-y « non validé », avec le motif, l'extrait et un conseil pour le SDR.", 409);
      }
    }

    const previousCallbackDate = action.callbackDate;
    const actionUpdate: Record<string, unknown> = {};
    if (body.note !== undefined) actionUpdate.note = body.note;
    // Backward compatibility: accept managerNote payloads from UI and store in note.
    if (body.managerNote !== undefined) actionUpdate.note = body.managerNote;
    if (body.contactId !== undefined) actionUpdate.contactId = body.contactId;
    if (body.callbackDate !== undefined) actionUpdate.callbackDate = new Date(body.callbackDate);
    if (body.meetingType !== undefined) actionUpdate.meetingType = body.meetingType;
    if (body.result !== undefined) actionUpdate.result = body.result;
    if (body.confirmationStatus !== undefined) {
      actionUpdate.confirmationStatus = body.confirmationStatus;
      actionUpdate.confirmationUpdatedAt = new Date();
      if (body.confirmationStatus === "CONFIRMED") {
        actionUpdate.confirmedAt = new Date();
        actionUpdate.confirmedById = session.user.id;
      }
      if (body.confirmationStatus !== "CONFIRMED") {
        actionUpdate.confirmedAt = null;
        actionUpdate.confirmedById = null;
      }
    }
    if (body.sdrId !== undefined) actionUpdate.sdrId = body.sdrId;
    if (body.meetingAddress !== undefined) actionUpdate.meetingAddress = body.meetingAddress;
    if (body.meetingJoinUrl !== undefined) actionUpdate.meetingJoinUrl = body.meetingJoinUrl;
    if (body.meetingPhone !== undefined) actionUpdate.meetingPhone = body.meetingPhone;
    if (body.channel !== undefined) actionUpdate.channel = body.channel;
    if (body.cancellationReason !== undefined) actionUpdate.cancellationReason = body.cancellationReason;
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

    const updated = await prisma.action.update({
      where: { id },
      data: actionUpdate,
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

    // A booked RDV that a manager cancels: tell the client and the commercial it
    // was assigned to (and to remove it from their calendar). Judged on the status
    // BEFORE this update, so a RDV the client never heard about stays silent.
    if (body.result === "MEETING_CANCELLED" && action.result === "MEETING_BOOKED") {
      const clientId = updated.campaign?.mission?.clientId;
      if (clientId) {
        if (canEmailClientAboutMeeting(action.confirmationStatus)) {
          void sendRdvCancelledEmailNotification(clientId, {
            contactFirstName: updated.contact?.firstName ?? null,
            contactLastName: updated.contact?.lastName ?? null,
            companyName: updated.contact?.company?.name ?? null,
            missionName: updated.campaign?.mission?.name ?? null,
            scheduledAt: updated.callbackDate ?? null,
            meetingChannel: updated.channel,
            meetingType: updated.meetingType as "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null,
            interlocuteurId: updated.interlocuteur?.id ?? updated.interlocuteurId ?? undefined,
          });
        } else {
          console.info(meetingEmailSkippedReason(action.id, action.confirmationStatus));
        }
      }
    }

    // SAS RDV: notify client ONLY when RDV becomes CONFIRMED
    if (
      body.confirmationStatus === "CONFIRMED" &&
      action.confirmationStatus !== "CONFIRMED" &&
      updated.result === "MEETING_BOOKED"
    ) {
      const clientId = updated.campaign?.mission?.clientId;
      if (clientId) {
        await createClientPortalNotification(clientId, {
          title: "Nouveau RDV confirmé",
          message: "Un rendez-vous a été confirmé pour une de vos missions.",
          type: "success",
          link: "/client/portal/meetings",
        });

        void sendNewRdvEmailNotification(clientId, {
          contactFirstName: updated.contact?.firstName ?? null,
          contactLastName: updated.contact?.lastName ?? null,
          companyName: updated.contact?.company?.name ?? null,
          missionName: updated.campaign?.mission?.name ?? null,
          scheduledAt: updated.callbackDate ?? null,
          meetingChannel: (updated.channel as any) ?? "CALL",
          meetingType: (updated.meetingType as any) ?? null,
          meetingJoinUrl: updated.meetingJoinUrl ?? null,
          meetingAddress: updated.meetingAddress ?? null,
          meetingPhone: updated.meetingPhone ?? null,
          interlocuteurId: updated.interlocuteur?.id ?? (updated as any).interlocuteurId ?? undefined,
        });
      }
    }

    if (
      body.feedbackOutcome !== undefined ||
      body.feedbackRecontact !== undefined ||
      body.feedbackNote !== undefined
    ) {
      const previousFeedback = await prisma.meetingFeedback.findUnique({ where: { actionId: id }, select: { outcome: true } });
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
    }

    return successResponse(updated);
  }
);

export const DELETE = withErrorHandler(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    await requireRole(["MANAGER"], request);
    const { id } = await params;

    const action = await prisma.action.findUnique({ where: { id } });
    if (!action) throw new NotFoundError("RDV introuvable");

    await prisma.action.delete({ where: { id } });
    return successResponse({ deleted: true });
  }
);
