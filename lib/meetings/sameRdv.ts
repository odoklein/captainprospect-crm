import { prisma } from "@/lib/prisma";
import { mergeSameRdvNote } from "@/lib/meetings/sameRdvNote";
import { createClientPortalNotification, sendRdvRescheduledEmailNotification } from "@/lib/notifications";

export { mergeSameRdvNote };

/**
 * One RDV per booking, even when it is saved twice.
 *
 * An SDR who books from the calendar and then also picks « RDV pris » in the
 * result picker (or saves the picker twice to fix the note) used to create one
 * RDV per save: three identical rows in Mes appels, in the SAS and on the
 * client's side (seen on 14 Dec 2026, three saves in 36 s).
 *
 * A RDV saved by the same SDR, on the same prospect and the same mission, less
 * than WINDOW_MS after a first one is the same RDV: the first row is updated
 * with what the new save brings (note, slot, format, category) and no second
 * row is created.
 *
 * Wider rule (14 Dec 2026): a prospect has one open RDV per mission. Booking
 * again while an RDV is still to come (not refused, not cancelled, no feedback,
 * slot not over by more than 2 h), whenever, moves that RDV to the new slot.
 * Same SDR only: another SDR is stopped earlier by the company ownership rule,
 * and must not move a colleague's RDV through a booking. A validated RDV that
 * moves is told to the client as moved.
 */

/** An RDV whose slot is over by more than this is history: a new booking is a new RDV (R2…). */
export const OPEN_RDV_GRACE_MS = 2 * 60 * 60_000;

export const SAME_RDV_WINDOW_MS = 15 * 60_000;

export interface SameRdvInput {
    sdrId: string;
    campaignId: string;
    contactId?: string | null;
    companyId?: string | null;
    note?: string | null;
    callbackDate?: Date | null;
    meetingType?: string | null;
    meetingCategory?: string | null;
    meetingAddress?: string | null;
    meetingJoinUrl?: string | null;
    meetingPhone?: string | null;
    interlocuteurId?: string | null;
    now?: Date;
}

/**
 * Updates the RDV this save repeats and returns its id; null when there is
 * none, and the caller creates the RDV as usual.
 */
export async function mergeIntoSameRdv(input: SameRdvInput): Promise<string | null> {
    if (!input.contactId && !input.companyId) return null;
    const now = input.now ?? new Date();

    // A company RDV and a contact RDV of that company are the same booking when
    // either side lacks the contact (the calendar books on the company).
    const prospect = input.contactId
        ? { OR: [{ contactId: input.contactId }, ...(input.companyId ? [{ companyId: input.companyId, contactId: null }] : [])] }
        : { companyId: input.companyId! };

    const select = {
        id: true, note: true, contactId: true, callbackDate: true, confirmationStatus: true, channel: true,
        meetingType: true, meetingJoinUrl: true, meetingAddress: true, meetingPhone: true, interlocuteurId: true,
        contact: { select: { firstName: true, lastName: true, company: { select: { name: true } } } },
        company: { select: { name: true } },
        campaign: { select: { mission: { select: { name: true, clientId: true } } } },
    } as const;
    const repeat = await prisma.action.findFirst({
        where: {
            sdrId: input.sdrId,
            campaignId: input.campaignId,
            result: "MEETING_BOOKED",
            createdAt: { gte: new Date(now.getTime() - SAME_RDV_WINDOW_MS) },
            ...prospect,
        },
        orderBy: { createdAt: "desc" },
        select,
    });
    const campaign = repeat ? null : await prisma.campaign.findUnique({ where: { id: input.campaignId }, select: { missionId: true } });
    const existing = repeat ?? (campaign
        ? await prisma.action.findFirst({
            where: {
                sdrId: input.sdrId,
                result: "MEETING_BOOKED",
                confirmationStatus: { in: ["PENDING", "CONFIRMED"] },
                meetingFeedback: { is: null },
                campaign: { is: { missionId: campaign.missionId } },
                OR: [{ callbackDate: null }, { callbackDate: { gte: new Date(now.getTime() - OPEN_RDV_GRACE_MS) } }],
                AND: [prospect],
            },
            orderBy: { createdAt: "desc" },
            select,
        })
        : null);
    if (!existing) return null;

    await prisma.action.update({
        where: { id: existing.id },
        data: {
            note: mergeSameRdvNote(existing.note, input.note),
            ...(input.callbackDate && { callbackDate: input.callbackDate }),
            ...(input.meetingCategory && { meetingCategory: input.meetingCategory as never }),
            // The details belong to the chosen format: a new format replaces them all.
            ...(input.meetingType && {
                meetingType: input.meetingType as never,
                meetingAddress: input.meetingAddress ?? null,
                meetingJoinUrl: input.meetingJoinUrl ?? null,
                meetingPhone: input.meetingPhone ?? null,
            }),
            ...(input.interlocuteurId && { interlocuteurId: input.interlocuteurId }),
            // The calendar booked on the company; the later save names the contact.
            ...(!existing.contactId && input.contactId && { contactId: input.contactId }),
        },
    });

    // A validated RDV moved to another slot: the client hears it, like any move.
    const moved = input.callbackDate && existing.callbackDate && Math.abs(input.callbackDate.getTime() - existing.callbackDate.getTime()) >= 60_000;
    const clientId = existing.campaign?.mission?.clientId;
    if (moved && existing.confirmationStatus === "CONFIRMED" && clientId) {
        try {
            await createClientPortalNotification(clientId, {
                title: "RDV déplacé",
                message: "Un rendez-vous de vos missions a été déplacé à une nouvelle date.",
                type: "info",
                link: "/client/portal/meetings",
            });
            void sendRdvRescheduledEmailNotification(clientId, {
                contactFirstName: existing.contact?.firstName ?? null,
                contactLastName: existing.contact?.lastName ?? null,
                companyName: existing.contact?.company?.name ?? existing.company?.name ?? null,
                missionName: existing.campaign?.mission?.name ?? null,
                scheduledAt: input.callbackDate ?? null,
                previousScheduledAt: existing.callbackDate,
                meetingChannel: (existing.channel as "CALL" | "EMAIL" | "LINKEDIN") ?? "CALL",
                meetingType: ((input.meetingType ?? existing.meetingType) as "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null) ?? null,
                meetingJoinUrl: input.meetingType ? input.meetingJoinUrl ?? null : existing.meetingJoinUrl,
                meetingAddress: input.meetingType ? input.meetingAddress ?? null : existing.meetingAddress,
                meetingPhone: input.meetingType ? input.meetingPhone ?? null : existing.meetingPhone,
                interlocuteurId: input.interlocuteurId ?? existing.interlocuteurId ?? undefined,
            });
        } catch (err) {
            console.error("[sameRdv] move notification failed", err);
        }
    }
    return existing.id;
}
