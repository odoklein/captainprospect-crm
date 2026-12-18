import { prisma } from "@/lib/prisma";

/**
 * A RDV moved to a new future date is a fresh RDV again: it comes back under
 * "À venir" without the feedback given on the old date, and a new feedback is
 * asked once the new date has passed (the « Mon avis » reminder and the
 * feedback emails look for a past RDV with no MeetingFeedback).
 *
 * The old feedback is not erased: it is archived in MeetingFeedbackHistory
 * (outcome, what the client or the commercial wrote, when it was given, the
 * slot it was about, when the RDV was moved). This holds for an absence
 * (NO_SHOW) as for an avis (POSITIVE, NEUTRAL, NEGATIVE).
 *
 * Fail-open: if the history table does not exist yet (migration unapplied) the
 * archive insert throws, nothing is deleted and the reschedule itself still
 * goes through: the RDV just keeps its old feedback as before.
 */
export async function resetFeedbackOnReschedule(opts: {
    actionId: string;
    previousCallbackDate: Date | null;
    newCallbackDate: Date | null | undefined;
    replacedById?: string | null;
    now?: Date;
}): Promise<boolean> {
    const { actionId, previousCallbackDate, newCallbackDate } = opts;
    const now = opts.now ?? new Date();
    if (!newCallbackDate || newCallbackDate.getTime() <= now.getTime()) return false;
    if (previousCallbackDate && previousCallbackDate.getTime() === newCallbackDate.getTime()) return false;

    try {
        const feedback = await prisma.meetingFeedback.findUnique({ where: { actionId } });
        if (!feedback) return false;

        await prisma.$transaction([
            prisma.meetingFeedbackHistory.create({
                data: {
                    actionId,
                    outcome: feedback.outcome,
                    recontactRequested: feedback.recontactRequested,
                    clientNote: feedback.clientNote,
                    source: feedback.source,
                    reportedAt: feedback.createdAt,
                    previousCallbackDate,
                    newCallbackDate,
                    replacedAt: now,
                    replacedById: opts.replacedById ?? null,
                },
            }),
            prisma.meetingFeedback.delete({ where: { actionId } }),
        ]);
        return true;
    } catch (err) {
        console.warn(`[feedbackHistory] feedback of ${actionId} not archived, left as is:`, err);
        return false;
    }
}

/** Former name, kept for the callers that only thought of absences: every feedback is archived now. */
export const resetAbsenceOnReschedule = resetFeedbackOnReschedule;

export interface AbsenceHistoryEntry {
    id: string;
    actionId: string;
    outcome: string;
    clientNote: string | null;
    reportedAt: Date;
    previousCallbackDate: Date | null;
    newCallbackDate: Date;
    replacedAt: Date;
}

/** Past absences of the given RDVs, newest first, keyed by action id. Empty when the table is missing. */
export async function loadAbsenceHistory(actionIds: string[]): Promise<Map<string, AbsenceHistoryEntry[]>> {
    const out = new Map<string, AbsenceHistoryEntry[]>();
    if (actionIds.length === 0) return out;
    try {
        const rows = await prisma.meetingFeedbackHistory.findMany({
            where: { actionId: { in: actionIds } },
            orderBy: { replacedAt: "desc" },
            select: {
                id: true,
                actionId: true,
                outcome: true,
                clientNote: true,
                reportedAt: true,
                previousCallbackDate: true,
                newCallbackDate: true,
                replacedAt: true,
            },
        });
        for (const r of rows) {
            const list = out.get(r.actionId) ?? [];
            list.push(r);
            out.set(r.actionId, list);
        }
    } catch (err) {
        console.warn("[feedbackHistory] history unavailable (migration unapplied?):", err);
    }
    return out;
}
