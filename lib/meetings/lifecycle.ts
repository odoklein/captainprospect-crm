// ============================================
// RDV LIFECYCLE — every change of an RDV's status goes through here.
//
// transitionMeeting() checks the change is allowed for the actor
// (status.ts canMoveMeeting), writes the stored facts so they agree
// (legacyWriteFor), logs a MeetingEvent and sends the notifications of that
// change (notifyMeetingChange). Feedback routes write the feedback row
// themselves, then call recordMeetingChange() with the status before and after.
//
// Notifications sent from here (and nowhere else for these changes):
//   → Validé (from Réservé, Refusé or Annulé)   client: portal + « nouveau RDV » email
//   → Annulé, when the client knew the RDV      client: portal + cancellation email
//                                                (not when the client cancelled)
//   → Annulé by someone other than its SDR      SDR: notification
//   → Refusé                                    SDR: notification with the reason
//   → Absent reported by a manager              SDR: notification (client and
//                                                commercial reports already do it)
// A slot move, the absence email and the rebooking of an absence keep their
// own messages in their routes.
// ============================================

import { prisma } from "@/lib/prisma";
import {
    canMoveMeeting,
    clientKnows,
    legacyWriteFor,
    meetingStatusOf,
    MEETING_STATUS_LABEL,
    type MeetingActorRole,
    type MeetingStatus,
} from "./status";
import { createClientPortalNotification, createNotification, sendNewRdvEmailNotification, sendRdvCancelledEmailNotification } from "@/lib/notifications";
import { getMeetingCancellationLabel } from "@/lib/constants/meetingCancellationReasons";

export interface MeetingActor {
    id: string | null;
    role: MeetingActorRole;
}

export const SYSTEM_ACTOR: MeetingActor = { id: null, role: "SYSTEM" };

/** A session user as an actor; unknown roles act as SDRs (the narrowest field role). */
export function actorOf(user: { id: string; role: string }): MeetingActor {
    const roles: MeetingActorRole[] = ["SDR", "BUSINESS_DEVELOPER", "BOOKER", "MANAGER", "CLIENT", "COMMERCIAL"];
    return { id: user.id, role: (roles as string[]).includes(user.role) ? (user.role as MeetingActorRole) : "SDR" };
}

export class MeetingTransitionError extends Error {
    constructor(message: string, readonly status = 409) {
        super(message);
        this.name = "MeetingTransitionError";
    }
}

const MEETING_SELECT = {
    id: true,
    result: true,
    confirmationStatus: true,
    confirmedAt: true,
    confirmedById: true,
    cancellationReason: true,
    sdrId: true,
    channel: true,
    callbackDate: true,
    meetingType: true,
    meetingJoinUrl: true,
    meetingAddress: true,
    meetingPhone: true,
    interlocuteurId: true,
    meetingFeedback: { select: { outcome: true, outOfScopeAt: true } },
    contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
    company: { select: { name: true } },
    campaign: { select: { mission: { select: { name: true, clientId: true } } } },
} as const;

async function loadMeeting(actionId: string) {
    return prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
}
type LoadedMeeting = NonNullable<Awaited<ReturnType<typeof loadMeeting>>>;

/**
 * Moves an RDV to a status. Returns the status before and after; throws
 * MeetingTransitionError when the actor may not make this change.
 * `data` is written in the same update (slot, note…).
 */
export async function transitionMeeting(
    actionId: string,
    to: Exclude<MeetingStatus, "HELD" | "NO_SHOW" | "CLOSED">,
    actor: MeetingActor,
    opts: { reason?: string | null; note?: string | null; data?: Record<string, unknown>; notify?: boolean; now?: Date } = {},
): Promise<{ from: MeetingStatus | null; to: MeetingStatus; changed: boolean }> {
    const now = opts.now ?? new Date();
    const row = await loadMeeting(actionId);
    if (!row) throw new MeetingTransitionError("RDV introuvable", 404);
    const from = meetingStatusOf(row);
    if (from === null) throw new MeetingTransitionError("Cette action n'est pas un RDV", 400);
    if (!canMoveMeeting(from, to, actor.role)) {
        throw new MeetingTransitionError(`Un RDV « ${MEETING_STATUS_LABEL[from]} » ne peut pas passer « ${MEETING_STATUS_LABEL[to]} » de votre part.`, 403);
    }
    // Back to Validé from Tenu or Absent: the feedback goes (absences are archived by the caller).
    const write = legacyWriteFor(to, row, { actorId: actor.id, reason: opts.reason, now });
    const changed = from !== to;
    if (!changed && !opts.data) return { from, to, changed: false };

    await prisma.action.update({ where: { id: actionId }, data: { ...(changed ? write : {}), ...(opts.data ?? {}) } });
    if (changed) {
        await recordMeetingChange({ actionId, from, to, actor, reason: opts.reason ?? null, note: opts.note ?? null, notify: opts.notify, row });
    }
    return { from, to, changed };
}

/** The status of an RDV now (null when it is not one, or does not exist). */
export async function currentMeetingStatus(actionId: string): Promise<MeetingStatus | null> {
    const row = await loadMeeting(actionId);
    return row ? meetingStatusOf(row) : null;
}

/**
 * Logs a change already written by the caller (feedback, rebooking, creation)
 * and sends its notifications. Never throws: a log or a message that fails
 * must not undo the change.
 */
export async function recordMeetingChange(input: {
    actionId: string;
    from: MeetingStatus | null;
    to: MeetingStatus | null;
    actor: MeetingActor;
    reason?: string | null;
    note?: string | null;
    notify?: boolean;
    row?: LoadedMeeting;
}): Promise<void> {
    const { actionId, from, to, actor } = input;
    if (!to || from === to) return;
    try {
        await prisma.meetingEvent.create({
            data: { actionId, fromStatus: from, toStatus: to, actorId: actor.id, actorRole: actor.role, reason: input.reason ?? null },
        });
    } catch (err) {
        console.error(`[meetings/lifecycle] event not logged for ${actionId}`, err);
    }
    if (input.notify === false) return;
    try {
        const row = input.row ?? (await loadMeeting(actionId));
        if (row) await notifyMeetingChange(row, from, to, actor, input.reason ?? null, input.note ?? null);
    } catch (err) {
        console.error(`[meetings/lifecycle] notifications failed for ${actionId}`, err);
    }
}

function reasonLabel(code: string | null): string | null {
    return code ? getMeetingCancellationLabel(code) : null;
}

async function notifyMeetingChange(row: LoadedMeeting, from: MeetingStatus | null, to: MeetingStatus, actor: MeetingActor, reason: string | null, note: string | null) {
    const clientId = row.campaign?.mission?.clientId ?? null;
    const contactName = [row.contact?.firstName, row.contact?.lastName].filter(Boolean).join(" ");
    const companyName = row.contact?.company?.name ?? row.company?.name ?? null;
    const who = contactName || companyName || "le prospect";
    const when = row.callbackDate
        ? row.callbackDate.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })
        : null;
    const email = {
        contactFirstName: row.contact?.firstName ?? null,
        contactLastName: row.contact?.lastName ?? null,
        companyName,
        missionName: row.campaign?.mission?.name ?? null,
        scheduledAt: row.callbackDate ?? null,
        meetingChannel: (row.channel as "CALL" | "EMAIL" | "LINKEDIN") ?? "CALL",
        meetingType: (row.meetingType as "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null) ?? null,
        meetingJoinUrl: row.meetingJoinUrl ?? null,
        meetingAddress: row.meetingAddress ?? null,
        meetingPhone: row.meetingPhone ?? null,
        interlocuteurId: row.interlocuteurId ?? undefined,
    };
    const tellSdr = (title: string, message: string, type: "info" | "warning" = "info") =>
        row.sdrId && row.sdrId !== actor.id ? createNotification({ userId: row.sdrId, title, message, type, link: "/sdr/meetings" }) : null;

    if (to === "CONFIRMED" && (from === "BOOKED" || from === "REFUSED" || from === "CANCELLED")) {
        if (clientId) {
            await createClientPortalNotification(clientId, {
                title: "Nouveau RDV confirmé",
                message: `Un rendez-vous avec ${who}${when ? ` le ${when}` : ""} a été confirmé.`,
                type: "success",
                link: "/client/portal/meetings",
            });
            void sendNewRdvEmailNotification(clientId, email);
        }
        if (from !== "BOOKED") await tellSdr("RDV rétabli", `Le RDV avec ${who} est de nouveau validé.`);
        return;
    }

    if (to === "CANCELLED") {
        const byClientSide = actor.role === "CLIENT" || actor.role === "COMMERCIAL";
        if (clientId && clientKnows(from) && !byClientSide) {
            await createClientPortalNotification(clientId, {
                title: "RDV annulé",
                message: `Le rendez-vous avec ${who}${when ? ` du ${when}` : ""} est annulé.`,
                type: "warning",
                link: "/client/portal/meetings",
            });
            void sendRdvCancelledEmailNotification(clientId, email);
        }
        const why = reasonLabel(reason);
        await tellSdr(
            "RDV annulé",
            `Le RDV avec ${who}${when ? ` du ${when}` : ""} a été annulé${byClientSide ? (actor.role === "CLIENT" ? " par le client" : " par le commercial") : ""}${why ? ` (${why.toLowerCase()})` : ""}.`,
            "warning",
        );
        return;
    }

    if (to === "REFUSED") {
        await tellSdr("RDV refusé", `Le RDV avec ${who} n'a pas été validé par le SAS${note ? ` : ${note}` : "."}`, "warning");
        return;
    }

    if (to === "NO_SHOW" && actor.role === "MANAGER") {
        await tellSdr("RDV absent", `${who} était absent${when ? ` au RDV du ${when}` : ""}. Reprenez un RDV : il repassera « À venir ».`, "warning");
    }
}
