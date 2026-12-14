import { prisma } from "@/lib/prisma";
import { mergeSameRdvNote } from "@/lib/meetings/sameRdvNote";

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
 */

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

    const existing = await prisma.action.findFirst({
        where: {
            sdrId: input.sdrId,
            campaignId: input.campaignId,
            result: "MEETING_BOOKED",
            createdAt: { gte: new Date(now.getTime() - SAME_RDV_WINDOW_MS) },
            ...prospect,
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, note: true, contactId: true },
    });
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
    return existing.id;
}
