// ============================================
// SAS SERVICE — the database side of lib/sas/rules.ts.
//
//   stampGrilleOnMeeting(actionId)          Action.grilleId = version in force at the call date
//   getMeetingReview(actionId, viewerId)    everything the chef de mission needs to decide
//   recordReview(actionId, reviewerId, in)  one transaction: the review + confirmationStatus (+ appeal decided)
//   requestAppeal(actionId, sdrId, comment) the SDR asks for a second listening
//   completeMeeting(actionId, sdrId, note)  the SDR says a « à compléter » is done: back at the top of the queue
//   recordFollowUp(actionId, managerId, in) what was done with the prospect after a final « non validé »
//   listQueue(viewerId)                     the sas: to listen, to complete, no recording, second listenings
//   listSdrOutcomes(sdrId)                  an SDR's own decisions (never another SDR's, never a ranking)
//
// A person decides; this file only stores what they decided and applies the
// confirmationStatus mapping of the schema contract.
// ============================================

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { NotFoundError, ValidationError } from "@/lib/api-utils";
import { grilleForCall, signedGrilleRequired } from "@/lib/grille/enforce";
import {
    appealWindowEnd,
    confirmationFor,
    courteousMessageDraft,
    decisionDue,
    holidaysAround,
    isFinalNotValidated,
    latestOfRound,
    nextRound,
    oldestAgeMinutes,
    reasonLabel,
    refuseAppeal,
    refuseCompletion,
    refuseFollowUp,
    refuseSecondReviewer,
    secondListeningDue,
    sortQueue,
    sortReviews,
    standingReview,
    toCompleteDue,
    validateFollowUp,
    validateReview,
    FOLLOW_UP_LABELS,
    SAS_CANCELLATION_REASON,
    VERDICT_LABELS,
    type CriterionSnapshot,
    type FollowUp,
    type ReviewInput,
    type ReviewRow,
    type SasVerdictValue,
} from "./rules";
import { notifyClientOfConfirmedMeeting, notifyManagersOfAppeal, notifyManagersOfCompletion, notifySdrOfDecision } from "./notify";

const QUEUE_LIMIT = 500;
const COMMENT_MAX = 1000;

const personName = (c: { firstName: string | null; lastName: string | null } | null | undefined, fallback: string) =>
    [c?.firstName, c?.lastName].filter(Boolean).join(" ") || fallback;

/** Same-origin player URL for a recording (streams private storage, see app/api/actions/[id]/recording). */
const recordingSrc = (actionId: string, url: string | null) =>
    url?.trim() ? `/api/actions/${actionId}/recording?v=${encodeURIComponent(url.trim().slice(-24))}` : null;

function isUniqueViolation(err: unknown): boolean {
    return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

// ── Grille version on a meeting ─────────────────────────────────────────

/**
 * Stores on a booked meeting the grille version in force at the call date.
 * Never overwrites one already set. Returns the version id, or null when none was in force.
 */
export async function stampGrilleOnMeeting(actionId: string): Promise<string | null> {
    const a = await prisma.action.findUnique({
        where: { id: actionId },
        select: { grilleId: true, createdAt: true, result: true, campaign: { select: { missionId: true } } },
    });
    if (!a) return null;
    if (a.grilleId) return a.grilleId;
    if (a.result !== "MEETING_BOOKED") return null;
    const g = await grilleForCall(a.campaign.missionId, a.createdAt);
    if (!g) return null;
    await prisma.action.updateMany({ where: { id: actionId, grilleId: null }, data: { grilleId: g.id } });
    return g.id;
}

/** Booking paths call this: a failure is logged and never fails the booking. */
export async function stampGrilleSafely(actionId: string | null | undefined): Promise<void> {
    if (!actionId) return;
    try {
        await stampGrilleOnMeeting(actionId);
    } catch (err) {
        console.error("[sas] stamping the grille version failed", actionId, err);
    }
}

// ── One meeting ───────────────────────────────────────────────────────

const REVIEW_SELECT = {
    id: true,
    round: true,
    attempt: true,
    verdict: true,
    reason: true,
    criteria: true,
    excerpt: true,
    excerptAt: true,
    advice: true,
    reviewerId: true,
    reviewer: { select: { id: true, name: true } },
    createdAt: true,
    completedAt: true,
    completionNote: true,
    followUp: true,
    followUpAt: true,
    followUpMessage: true,
    followUpBy: { select: { id: true, name: true } },
} satisfies Prisma.SasReviewSelect;

const MEETING_SELECT = {
    id: true,
    sdrId: true,
    result: true,
    confirmationStatus: true,
    cancellationReason: true,
    createdAt: true,
    callbackDate: true,
    callRecordingUrl: true,
    callTranscription: true,
    callSummary: true,
    grilleId: true,
    sdr: { select: { id: true, name: true } },
    contact: { select: { firstName: true, lastName: true, title: true } },
    company: { select: { name: true } },
    interlocuteur: { select: { firstName: true, lastName: true } },
    campaign: { select: { missionId: true, mission: { select: { id: true, name: true, client: { select: { id: true, name: true } } } } } },
    sasReviews: { select: REVIEW_SELECT, orderBy: [{ round: "asc" }, { attempt: "asc" }] },
    sasAppeal: { select: { requestedById: true, requestedAt: true, decidedAt: true, comment: true } },
} satisfies Prisma.ActionSelect;

type MeetingRow = Prisma.ActionGetPayload<{ select: typeof MEETING_SELECT }>;

async function loadGrilleFor(row: Pick<MeetingRow, "grilleId" | "createdAt" | "campaign">) {
    const id = row.grilleId ?? (await grilleForCall(row.campaign.missionId, row.createdAt))?.id ?? null;
    if (!id) return null;
    return prisma.grille.findUnique({
        where: { id },
        select: {
            id: true,
            version: true,
            acceptedAt: true,
            acceptedByName: true,
            criteria: { where: { kind: "MANDATORY" }, orderBy: { position: "asc" }, select: { id: true, label: true, guidance: true } },
        },
    });
}

const reviewRows = (row: MeetingRow): ReviewRow[] =>
    row.sasReviews.map((r) => ({ round: r.round, attempt: r.attempt, verdict: r.verdict as SasVerdictValue, reviewerId: r.reviewerId, createdAt: r.createdAt, completedAt: r.completedAt }));

export async function getMeetingReview(actionId: string, viewerId: string, now = new Date()) {
    const row = await prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
    if (!row || (row.result !== "MEETING_BOOKED" && row.result !== "MEETING_CANCELLED")) throw new NotFoundError("RDV introuvable");
    const holidays = holidaysAround(now);
    const [grille, sasRequired] = await Promise.all([loadGrilleFor(row), signedGrilleRequired()]);
    const reviews = reviewRows(row);
    const r1 = latestOfRound(row.sasReviews, 1);
    const standing = standingReview(row.sasReviews);
    const next = row.result === "MEETING_BOOKED" ? nextRound(reviews, row.sasAppeal) : { refusal: "Ce RDV est annulé." };
    const secondRefusal = "round" in next && next.round === 2 ? refuseSecondReviewer(r1?.reviewerId, viewerId) : null;
    const final = isFinalNotValidated(reviews, row.sasAppeal, now, holidays);
    const prospect = personName(row.contact, row.company?.name ?? "le prospect");
    const clientName = row.campaign.mission.client?.name ?? "";
    const due = decisionDue(row.createdAt, row.callbackDate, holidays);

    return {
        sasRequired,
        meeting: {
            id: row.id,
            sdr: row.sdr,
            prospect,
            prospectTitle: row.contact?.title ?? null,
            companyName: row.company?.name ?? null,
            mission: { id: row.campaign.mission.id, name: row.campaign.mission.name },
            client: row.campaign.mission.client,
            bookedAt: row.createdAt.toISOString(),
            meetingAt: row.callbackDate?.toISOString() ?? null,
            confirmationStatus: row.confirmationStatus,
            hasRecording: Boolean(row.callRecordingUrl?.trim()),
            recordingSrc: recordingSrc(row.id, row.callRecordingUrl),
            transcription: row.callTranscription ?? null,
            summary: row.callSummary ?? null,
        },
        grille: grille
            ? { id: grille.id, version: grille.version, acceptedAt: grille.acceptedAt?.toISOString() ?? null, acceptedByName: grille.acceptedByName, criteria: grille.criteria }
            : null,
        reviews: sortReviews(row.sasReviews).map((r) => ({
            round: r.round,
            attempt: r.attempt,
            verdict: r.verdict,
            verdictLabel: VERDICT_LABELS[r.verdict as SasVerdictValue],
            reason: r.reason,
            reasonLabel: reasonLabel(r.reason),
            criteria: (Array.isArray(r.criteria) ? r.criteria : []) as unknown as CriterionSnapshot[],
            excerpt: r.excerpt,
            excerptAt: r.excerptAt,
            advice: r.advice,
            reviewer: r.reviewer,
            createdAt: r.createdAt.toISOString(),
            completedAt: r.completedAt?.toISOString() ?? null,
            completionNote: r.completionNote,
        })),
        appeal: row.sasAppeal
            ? {
                requestedAt: row.sasAppeal.requestedAt.toISOString(),
                decidedAt: row.sasAppeal.decidedAt?.toISOString() ?? null,
                comment: row.sasAppeal.comment,
                due: secondListeningDue(row.sasAppeal.requestedAt, holidays).toISOString(),
            }
            : null,
        deadlines: {
            decisionDue: due.toISOString(),
            decisionLate: reviews.length === 0 && due.getTime() < now.getTime(),
            toCompleteDue: r1?.verdict === "TO_COMPLETE" ? toCompleteDue(r1.createdAt, holidays).toISOString() : null,
            appealWindowEnd: r1?.verdict === "NOT_VALIDATED" ? appealWindowEnd(r1.createdAt, holidays).toISOString() : null,
        },
        round: "round" in next ? next.round : null,
        refusal: "refusal" in next ? next.refusal : secondRefusal,
        finalNotValidated: final,
        // Final « non validé »: what the chef de mission chose, by whom and when (on the standing review).
        followUp: standing?.followUp
            ? {
                choice: standing.followUp as FollowUp,
                label: FOLLOW_UP_LABELS[standing.followUp as FollowUp],
                at: standing.followUpAt?.toISOString() ?? null,
                by: standing.followUpBy,
                message: standing.followUpMessage,
            }
            : null,
        // Until chosen, a draft to edit. Only shown; the engine never sends it.
        followUpDraft: final && clientName && !standing?.followUp
            ? courteousMessageDraft({
                prospectFirstName: row.contact?.firstName,
                prospectLastName: row.contact?.lastName,
                clientName,
                meetingAt: row.callbackDate,
                senderName: personName(row.interlocuteur, ""),
            })
            : null,
    };
}

// ── Decide ────────────────────────────────────────────────────────────

export async function recordReview(actionId: string, reviewerId: string, input: ReviewInput, now = new Date()) {
    await stampGrilleSafely(actionId);
    const row = await prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
    if (!row) throw new NotFoundError("RDV introuvable");
    if (row.result !== "MEETING_BOOKED") throw new ValidationError("Ce RDV est annulé : il ne passe plus au sas.");

    const reviews = reviewRows(row);
    const next = nextRound(reviews, row.sasAppeal);
    if ("refusal" in next) throw new ValidationError(next.refusal);
    const r1 = latestOfRound(reviews, 1);
    if (next.round === 2) {
        const refusal = refuseSecondReviewer(r1?.reviewerId, reviewerId);
        if (refusal) throw new ValidationError(refusal);
    }

    const grille = await loadGrilleFor(row);
    const checked = validateReview(input, {
        mandatory: grille ? grille.criteria.map((c) => ({ id: c.id, label: c.label })) : null,
        hasRecording: Boolean(row.callRecordingUrl?.trim()),
        round: next.round,
    });
    if (!checked.ok) throw new ValidationError(checked.errors.join(" "));
    const review = checked.review;
    const mapping = confirmationFor(review.verdict);

    const data = {
        grilleId: grille?.id ?? null,
        verdict: review.verdict,
        reason: review.reason,
        criteria: review.criteria as unknown as Prisma.InputJsonValue,
        excerpt: review.excerpt,
        excerptAt: review.excerptAt,
        advice: review.advice,
        reviewerId,
    };

    try {
        await prisma.$transaction(async (tx) => {
            // A new row for every decision: after a « à compléter » the next one is attempt n+1.
            // Two people deciding at once hit the unique (actionId, round, attempt): one wins.
            await tx.sasReview.create({ data: { ...data, actionId, round: next.round, attempt: next.attempt, createdAt: now } });

            if (next.round === 2) {
                const decided = await tx.sasAppeal.updateMany({ where: { actionId, decidedAt: null }, data: { decidedAt: now } });
                if (decided.count !== 1) throw new ValidationError("Cette seconde écoute vient d'être faite par quelqu'un d'autre. Rechargez la page.");
            }

            const confirmed = mapping.confirmationStatus === "CONFIRMED";
            await tx.action.update({
                where: { id: actionId },
                data: {
                    grilleId: row.grilleId ?? grille?.id ?? null,
                    confirmationStatus: mapping.confirmationStatus,
                    confirmationUpdatedAt: now,
                    confirmedAt: confirmed ? now : null,
                    confirmedById: confirmed ? reviewerId : null,
                    // Only the sas's own reason is written or cleared; another reason stays as it was.
                    ...(mapping.cancellationReason
                        ? { cancellationReason: mapping.cancellationReason }
                        : row.cancellationReason === SAS_CANCELLATION_REASON
                            ? { cancellationReason: null }
                            : {}),
                },
            });
        });
    } catch (err) {
        if (isUniqueViolation(err)) throw new ValidationError("Une décision vient d'être enregistrée par quelqu'un d'autre. Rechargez la page.");
        throw err;
    }

    // Outside the transaction: what leaves once a person has decided.
    if (review.verdict === "VALIDATED" && row.confirmationStatus !== "CONFIRMED") void notifyClientOfConfirmedMeeting(actionId);
    void notifySdrOfDecision({ sdrId: row.sdrId, verdict: review.verdict, round: next.round, who: personName(row.contact, row.company?.name ?? "votre prospect") });

    return getMeetingReview(actionId, reviewerId, now);
}

// ── Appeal ────────────────────────────────────────────────────────────

export async function requestAppeal(actionId: string, sdrId: string, comment: string | null | undefined, now = new Date()) {
    const row = await prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
    // An SDR asking about someone else's meeting learns nothing about it.
    if (!row || row.sdrId !== sdrId) throw new NotFoundError("RDV introuvable");
    const refusal = refuseAppeal({
        requesterId: sdrId,
        meetingSdrId: row.sdrId,
        reviews: reviewRows(row),
        appeal: row.sasAppeal,
        now,
        holidays: holidaysAround(now),
    });
    if (refusal) throw new ValidationError(refusal);
    const text = (comment ?? "").trim();
    if (text.length > COMMENT_MAX) throw new ValidationError(`Le commentaire dépasse ${COMMENT_MAX} caractères.`);
    try {
        await prisma.sasAppeal.create({ data: { actionId, requestedById: sdrId, comment: text || null, requestedAt: now } });
    } catch (err) {
        if (isUniqueViolation(err)) throw new ValidationError("Une seconde écoute a déjà été demandée pour ce RDV.");
        throw err;
    }
    void notifyManagersOfAppeal(personName(row.contact, row.company?.name ?? "un prospect"));
    return { requestedAt: now.toISOString(), due: secondListeningDue(now, holidaysAround(now)).toISOString() };
}

// ── « J'ai complété » ───────────────────────────────────────────────────

export async function completeMeeting(actionId: string, sdrId: string, note: string, now = new Date()) {
    const row = await prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
    if (!row || row.sdrId !== sdrId) throw new NotFoundError("RDV introuvable");
    if (row.result !== "MEETING_BOOKED") throw new ValidationError("Ce RDV est annulé.");
    const refusal = refuseCompletion({ requesterId: sdrId, meetingSdrId: row.sdrId, reviews: reviewRows(row), note, now, holidays: holidaysAround(now) });
    if (refusal) throw new ValidationError(refusal);
    const latest = latestOfRound(row.sasReviews, 1)!;
    // Guarded: only the standing « à compléter », only once.
    const done = await prisma.sasReview.updateMany({
        where: { id: latest.id, verdict: "TO_COMPLETE", completedAt: null },
        data: { completedAt: now, completionNote: note.trim() },
    });
    if (done.count !== 1) throw new ValidationError("Ce RDV vient de changer. Rechargez la page.");
    void notifyManagersOfCompletion(personName(row.contact, row.company?.name ?? "un prospect"));
    return { completedAt: now.toISOString() };
}

// ── Follow-up of a final « non validé » ───────────────────────────────

export async function recordFollowUp(actionId: string, managerId: string, input: { followUp: FollowUp; message?: string | null }, now = new Date()) {
    const row = await prisma.action.findUnique({ where: { id: actionId }, select: MEETING_SELECT });
    if (!row) throw new NotFoundError("RDV introuvable");
    const standing = standingReview(row.sasReviews);
    const refusal = refuseFollowUp({
        reviews: reviewRows(row),
        appeal: row.sasAppeal,
        alreadyRecorded: Boolean(standing?.followUp),
        now,
        holidays: holidaysAround(now),
    });
    if (refusal || !standing) throw new ValidationError(refusal ?? "Ce RDV n'est pas passé au sas.");
    const checked = validateFollowUp(input);
    if (!checked.ok) throw new ValidationError(checked.error);
    // Records the choice only: nothing is sent to the prospect or the client from here.
    const saved = await prisma.sasReview.updateMany({
        where: { id: standing.id, followUp: null },
        data: { followUp: checked.followUp, followUpMessage: checked.message, followUpAt: now, followUpById: managerId },
    });
    if (saved.count !== 1) throw new ValidationError("La suite vient d'être enregistrée par quelqu'un d'autre. Rechargez la page.");
    return getMeetingReview(actionId, managerId, now);
}

// ── Queue ─────────────────────────────────────────────────────────────

export async function listQueue(viewerId: string, now = new Date()) {
    const holidays = holidaysAround(now);
    const [pending, appeals, sasRequired] = await Promise.all([
        prisma.action.findMany({
            where: { result: "MEETING_BOOKED", confirmationStatus: "PENDING" },
            select: {
                id: true,
                createdAt: true,
                callbackDate: true,
                callRecordingUrl: true,
                sdr: { select: { id: true, name: true } },
                contact: { select: { firstName: true, lastName: true } },
                company: { select: { name: true } },
                campaign: { select: { mission: { select: { id: true, name: true, client: { select: { name: true } } } } } },
                sasReviews: {
                    where: { round: 1 },
                    orderBy: { attempt: "desc" },
                    take: 1,
                    select: { verdict: true, createdAt: true, attempt: true, completedAt: true, completionNote: true },
                },
            },
            orderBy: { createdAt: "asc" },
            take: QUEUE_LIMIT,
        }),
        prisma.sasAppeal.findMany({
            where: { decidedAt: null, action: { result: "MEETING_BOOKED" } },
            select: {
                requestedAt: true,
                comment: true,
                action: {
                    select: {
                        id: true,
                        createdAt: true,
                        callbackDate: true,
                        sdr: { select: { id: true, name: true } },
                        contact: { select: { firstName: true, lastName: true } },
                        company: { select: { name: true } },
                        campaign: { select: { mission: { select: { id: true, name: true, client: { select: { name: true } } } } } },
                        sasReviews: { where: { round: 1 }, orderBy: { attempt: "desc" }, take: 1, select: { reviewerId: true, reviewer: { select: { name: true } } } },
                    },
                },
            },
            orderBy: { requestedAt: "asc" },
            take: QUEUE_LIMIT,
        }),
        signedGrilleRequired(),
    ]);

    type Base = (typeof pending)[number];
    const card = (a: Pick<Base, "id" | "createdAt" | "callbackDate" | "sdr" | "contact" | "company" | "campaign">) => ({
        id: a.id,
        prospect: personName(a.contact, a.company?.name ?? "Société"),
        companyName: a.company?.name ?? null,
        mission: a.campaign.mission.name,
        client: a.campaign.mission.client?.name ?? null,
        sdr: a.sdr,
        bookedAt: a.createdAt,
        meetingAt: a.callbackDate,
    });

    const toListen: Array<ReturnType<typeof card> & { enteredAt: Date; returned: boolean; priority: boolean; completionNote: string | null; attempt: number }> = [];
    const toComplete: Array<ReturnType<typeof card> & { due: Date }> = [];
    const noRecording: Array<ReturnType<typeof card>> = [];
    for (const a of pending) {
        const r1 = a.sasReviews[0];
        if (!r1) {
            if (a.callRecordingUrl?.trim()) toListen.push({ ...card(a), enteredAt: a.createdAt, returned: false, priority: false, completionNote: null, attempt: 1 });
            else noRecording.push(card(a));
            continue;
        }
        if (r1.verdict !== "TO_COMPLETE") continue;
        const due = toCompleteDue(r1.createdAt, holidays);
        const back = { ...card(a), returned: true, completionNote: r1.completionNote, attempt: r1.attempt + 1 };
        // The SDR says it is done: back at the top of the queue.
        if (r1.completedAt) toListen.push({ ...back, enteredAt: r1.completedAt, priority: true });
        // The SDR's working day is over: back in the sas, whatever was done.
        else if (now.getTime() > due.getTime()) toListen.push({ ...back, enteredAt: due, priority: false });
        else toComplete.push({ ...card(a), due });
    }

    const iso = (d: Date | null) => d?.toISOString() ?? null;
    const sorted = sortQueue(toListen, holidays);
    return {
        sasRequired,
        oldestAgeMinutes: oldestAgeMinutes(sorted, now),
        toListen: sorted.map((i) => ({ ...i, bookedAt: i.bookedAt.toISOString(), meetingAt: iso(i.meetingAt), enteredAt: i.enteredAt.toISOString(), due: i.due.toISOString(), late: i.due.getTime() < now.getTime() })),
        toComplete: toComplete.map((i) => ({ ...i, bookedAt: i.bookedAt.toISOString(), meetingAt: iso(i.meetingAt), due: i.due.toISOString() })),
        noRecording: noRecording.map((i) => ({ ...i, bookedAt: i.bookedAt.toISOString(), meetingAt: iso(i.meetingAt) })),
        secondListenings: appeals.map((ap) => {
            const first = ap.action.sasReviews[0];
            const due = secondListeningDue(ap.requestedAt, holidays);
            return {
                ...card(ap.action),
                bookedAt: ap.action.createdAt.toISOString(),
                meetingAt: iso(ap.action.callbackDate),
                requestedAt: ap.requestedAt.toISOString(),
                comment: ap.comment,
                due: due.toISOString(),
                late: due.getTime() < now.getTime(),
                firstReviewer: first?.reviewer?.name ?? null,
                // The first reviewer does not take the second listening.
                canTake: !first || first.reviewerId !== viewerId,
            };
        }),
    };
}

// ── The SDR's own decisions ─────────────────────────────────────────────

export async function listSdrOutcomes(sdrId: string, now = new Date()) {
    const holidays = holidaysAround(now);
    const [rows, sasRequired] = await Promise.all([
        prisma.action.findMany({
            where: { sdrId, sasReviews: { some: {} } },
            select: {
                id: true,
                sasReviews: {
                    // No reviewer identity for the SDR: the decision is the sas's, not a person's score.
                    select: { round: true, attempt: true, verdict: true, reason: true, criteria: true, excerpt: true, excerptAt: true, advice: true, createdAt: true, reviewerId: true, completedAt: true, completionNote: true },
                    orderBy: [{ round: "asc" }, { attempt: "asc" }],
                },
                sasAppeal: { select: { requestedById: true, requestedAt: true, decidedAt: true } },
            },
            orderBy: { createdAt: "desc" },
            take: QUEUE_LIMIT,
        }),
        signedGrilleRequired(),
    ]);

    return {
        sasRequired,
        outcomes: rows.map((a) => {
            const reviews = a.sasReviews.map((r) => ({ round: r.round, attempt: r.attempt, verdict: r.verdict as SasVerdictValue, reviewerId: r.reviewerId, createdAt: r.createdAt, completedAt: r.completedAt }));
            const standing = standingReview(a.sasReviews)!;
            const r1 = latestOfRound(a.sasReviews, 1);
            const appealRefusal = refuseAppeal({ requesterId: sdrId, meetingSdrId: sdrId, reviews, appeal: a.sasAppeal, now, holidays });
            // The note is checked on submit; here only whether the action is open.
            const completionRefusal = refuseCompletion({ requesterId: sdrId, meetingSdrId: sdrId, reviews, note: "x", now, holidays });
            return {
                actionId: a.id,
                verdict: standing.verdict,
                verdictLabel: VERDICT_LABELS[standing.verdict as SasVerdictValue],
                round: standing.round,
                reason: standing.reason,
                reasonLabel: reasonLabel(standing.reason),
                criteria: ((Array.isArray(standing.criteria) ? standing.criteria : []) as unknown as CriterionSnapshot[]).map((c) => ({
                    label: c.label,
                    check: c.check,
                    note: c.note ?? null,
                    atSecond: c.atSecond ?? null,
                })),
                excerpt: standing.excerpt,
                excerptAt: standing.excerptAt,
                advice: standing.advice,
                decidedAt: standing.createdAt.toISOString(),
                toCompleteDue: standing.verdict === "TO_COMPLETE" ? toCompleteDue(standing.createdAt, holidays).toISOString() : null,
                completedAt: standing.completedAt?.toISOString() ?? null,
                completionNote: standing.completionNote,
                canComplete: completionRefusal === null,
                // Earlier decisions of this meeting (each « à compléter » kept), oldest first.
                history: a.sasReviews
                    .filter((r) => r !== standing)
                    .map((r) => ({
                        round: r.round,
                        attempt: r.attempt,
                        verdict: r.verdict,
                        verdictLabel: VERDICT_LABELS[r.verdict as SasVerdictValue],
                        reasonLabel: reasonLabel(r.reason),
                        decidedAt: r.createdAt.toISOString(),
                        completedAt: r.completedAt?.toISOString() ?? null,
                    })),
                appeal: a.sasAppeal
                    ? {
                        requestedAt: a.sasAppeal.requestedAt.toISOString(),
                        decidedAt: a.sasAppeal.decidedAt?.toISOString() ?? null,
                        due: secondListeningDue(a.sasAppeal.requestedAt, holidays).toISOString(),
                    }
                    : null,
                canAppeal: appealRefusal === null,
                appealDeadline: r1?.verdict === "NOT_VALIDATED" && !latestOfRound(a.sasReviews, 2)
                    ? appealWindowEnd(r1.createdAt, holidays).toISOString()
                    : null,
            };
        }),
    };
}

export type SasMeetingReview = Awaited<ReturnType<typeof getMeetingReview>>;
export type SasQueue = Awaited<ReturnType<typeof listQueue>>;
export type SasSdrOutcomes = Awaited<ReturnType<typeof listSdrOutcomes>>;
