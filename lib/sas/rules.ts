// ============================================
// SAS RULES — « Rien ne passe sans être écouté. » Pure: no database, no clock.
//
// A chef de mission listens to every booked meeting and judges each mandatory
// criterion of the grille version in force on the call date. This file holds
// what a decision must contain, what it does to Action.confirmationStatus,
// the working-day deadlines, the queue order and the French labels.
//
// Contract (prisma/schema.prisma, SasReview / SasAppeal):
//   VALIDATED      → confirmationStatus CONFIRMED
//   TO_COMPLETE    → stays PENDING; the SDR has one working day, then it is back in the sas
//   NOT_VALIDATED  → CANCELLED, cancellationReason "sas_not_validated"
//                    (round 1 already: a second listening that validates turns it back to CONFIRMED)
// Round 2 (the second listening) is final and done by someone else than round 1.
// Nothing here decides: these rules only check what a person decided.
// ============================================

import { addDaysToKey } from "@/lib/planning/board-shared";
import { isWorkingDay, parisKey, parisMidnight } from "@/lib/manager-pilotage/calendar";

// ── Vocabulary ─────────────────────────────────────────────────────────

export const SAS_VERDICTS = ["VALIDATED", "TO_COMPLETE", "NOT_VALIDATED"] as const;
export type SasVerdictValue = (typeof SAS_VERDICTS)[number];

export const SAS_REASONS = [
    "DECISION_MAKER",
    "OFF_TARGET_COMPANY",
    "NO_NEED",
    "CONSENT_UNCERTAIN",
    "NO_RECORDING_NOTICE",
    "DUPLICATE",
    "NO_RECORDING",
] as const;
export type SasReasonValue = (typeof SAS_REASONS)[number];

export const CRITERION_CHECKS = ["MET", "MISSING", "CONTRADICTED"] as const;
export type CriterionCheck = (typeof CRITERION_CHECKS)[number];

export const VERDICT_LABELS: Record<SasVerdictValue, string> = {
    VALIDATED: "Validé",
    TO_COMPLETE: "À compléter",
    NOT_VALIDATED: "Non validé",
};

export const REASON_LABELS: Record<SasReasonValue, string> = {
    DECISION_MAKER: "décideur non conforme",
    OFF_TARGET_COMPANY: "entreprise hors cible",
    NO_NEED: "besoin non exprimé",
    CONSENT_UNCERTAIN: "accord du prospect incertain",
    NO_RECORDING_NOTICE: "annonce d'enregistrement absente",
    DUPLICATE: "doublon",
    NO_RECORDING: "enregistrement manquant",
};

export const CHECK_LABELS: Record<CriterionCheck, string> = {
    MET: "Conforme",
    MISSING: "Absent",
    CONTRADICTED: "Contredit",
};

/** cancellationReason written on a meeting the sas did not validate. */
export const SAS_CANCELLATION_REASON = "sas_not_validated";

export const EXCERPT_MAX = 2000;
export const ADVICE_MAX = 2000;
export const NOTE_MAX = 500;

/** Working days the chef de mission has to decide (and always before the meeting). */
export const DECISION_WORKING_DAYS = 1;
/** Working days the SDR has to complete a « à compléter ». */
export const TO_COMPLETE_WORKING_DAYS = 1;
/** Working days the SDR has to ask for a second listening of a « non validé ». */
export const APPEAL_WINDOW_WORKING_DAYS = 5;
/** Working days the second listening must be done in. */
export const SECOND_LISTENING_WORKING_DAYS = 2;

export function reasonLabel(reason: string | null | undefined): string | null {
    return reason && reason in REASON_LABELS ? REASON_LABELS[reason as SasReasonValue] : null;
}

// ── Calendar: French public holidays and working-day deadlines ──────────

/** Easter Sunday (Gregorian, anonymous algorithm) as a "YYYY-MM-DD" key. */
export function easterKey(year: number): string {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The eleven French public holidays (metropolitan France) of a year, as day keys. */
export function frenchPublicHolidays(year: number): string[] {
    const easter = easterKey(year);
    const fixed = ["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"].map((md) => `${year}-${md}`);
    return [...fixed, addDaysToKey(easter, 1), addDaysToKey(easter, 39), addDaysToKey(easter, 50)].sort();
}

/** Holidays of the years around `at` (the year before and after too, so a deadline across New Year is right). */
export function holidaysAround(at: Date, extra: Iterable<string> = []): Set<string> {
    const year = Number(parisKey(at).slice(0, 4));
    const out = new Set<string>(extra);
    for (const y of [year - 1, year, year + 1]) for (const k of frenchPublicHolidays(y)) out.add(k);
    return out;
}

/**
 * End (23:59:59.999, Paris) of the n-th working day after the Paris day of `at`.
 * Booked Monday 15:00, n = 1 → Tuesday evening. Booked Friday or Saturday → Monday evening.
 */
export function workingDayDeadline(at: Date, n: number, holidays: ReadonlySet<string>): Date {
    let key = parisKey(at);
    let counted = 0;
    // Bounded: a calendar made only of holidays must not loop forever.
    for (let steps = 0; counted < n && steps < 400; steps++) {
        key = addDaysToKey(key, 1);
        if (isWorkingDay(key, holidays)) counted++;
    }
    return new Date(parisMidnight(addDaysToKey(key, 1)).getTime() - 1);
}

/** When the sas must decide: one working day after booking, and never after the meeting itself. */
export function decisionDue(bookedAt: Date, meetingAt: Date | null, holidays: ReadonlySet<string>): Date {
    const due = workingDayDeadline(bookedAt, DECISION_WORKING_DAYS, holidays);
    return meetingAt && meetingAt.getTime() < due.getTime() ? meetingAt : due;
}

export function toCompleteDue(decidedAt: Date, holidays: ReadonlySet<string>): Date {
    return workingDayDeadline(decidedAt, TO_COMPLETE_WORKING_DAYS, holidays);
}

export function appealWindowEnd(decidedAt: Date, holidays: ReadonlySet<string>): Date {
    return workingDayDeadline(decidedAt, APPEAL_WINDOW_WORKING_DAYS, holidays);
}

export function secondListeningDue(requestedAt: Date, holidays: ReadonlySet<string>): Date {
    return workingDayDeadline(requestedAt, SECOND_LISTENING_WORKING_DAYS, holidays);
}

// ── Decision input ─────────────────────────────────────────────────────

export type CriterionJudgement = { criterionId: string; check: CriterionCheck; note?: string | null; atSecond?: number | null };

export type ReviewInput = {
    verdict: SasVerdictValue;
    reason?: SasReasonValue | null;
    criteria: CriterionJudgement[];
    excerpt?: string | null;
    excerptAt?: number | null;
    advice?: string | null;
};

export type ReviewContext = {
    /** Mandatory criteria of the grille version on the meeting; null when the meeting has no version. */
    mandatory: Array<{ id: string; label: string }> | null;
    hasRecording: boolean;
    round: 1 | 2;
};

/** The row stored in SasReview.criteria: what was judged, with the label as it was that day. */
export type CriterionSnapshot = { criterionId: string; label: string; check: CriterionCheck; note?: string; atSecond?: number };

export type CleanReview = {
    verdict: SasVerdictValue;
    reason: SasReasonValue | null;
    criteria: CriterionSnapshot[];
    excerpt: string | null;
    excerptAt: number | null;
    advice: string | null;
};

const clean = (s: string | null | undefined): string | null => {
    const t = (s ?? "").trim();
    return t ? t : null;
};
const second = (n: number | null | undefined): number | null =>
    typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;

/**
 * Checks a decision against the grille version and the recording.
 * Returns the cleaned review to store, or the list of what is wrong (French, for the screen).
 */
export function validateReview(input: ReviewInput, ctx: ReviewContext): { ok: true; review: CleanReview } | { ok: false; errors: string[] } {
    const errors: string[] = [];
    const verdict = input.verdict;
    if (!SAS_VERDICTS.includes(verdict)) return { ok: false, errors: ["Issue inconnue."] };
    const reason = input.reason ?? null;
    if (reason !== null && !SAS_REASONS.includes(reason)) errors.push("Motif inconnu.");

    const excerpt = clean(input.excerpt);
    const advice = clean(input.advice);
    if (excerpt && excerpt.length > EXCERPT_MAX) errors.push(`L'extrait dépasse ${EXCERPT_MAX} caractères.`);
    if (advice && advice.length > ADVICE_MAX) errors.push(`Le conseil dépasse ${ADVICE_MAX} caractères.`);

    if (verdict === "VALIDATED" && reason) errors.push("Un RDV validé n'a pas de motif.");
    if (verdict !== "VALIDATED" && !reason) errors.push("Choisissez un motif.");
    if (ctx.round === 2 && verdict === "TO_COMPLETE") errors.push("La seconde écoute est définitive : validé ou non validé.");

    // No recording: nothing can be listened to, so the only possible decision is « enregistrement manquant ».
    if (!ctx.hasRecording) {
        if (verdict !== "NOT_VALIDATED" || reason !== "NO_RECORDING") {
            errors.push("Sans enregistrement joint, le RDV ne peut être que non validé, motif « enregistrement manquant ».");
        }
        if (!advice) errors.push("Écrivez un conseil pour le SDR.");
        return errors.length ? { ok: false, errors } : { ok: true, review: { verdict, reason, criteria: [], excerpt, excerptAt: null, advice } };
    }
    if (reason === "NO_RECORDING") errors.push("Un enregistrement est joint : choisissez un autre motif.");

    // No grille version on the meeting: there is nothing to judge it against.
    if (!ctx.mandatory) {
        if (verdict !== "NOT_VALIDATED") errors.push("Aucune version de grille n'était en vigueur à la date de l'appel : le RDV ne peut pas être validé.");
        if (verdict === "NOT_VALIDATED" && !advice) errors.push("Écrivez un conseil pour le SDR.");
        return errors.length ? { ok: false, errors } : { ok: true, review: { verdict, reason, criteria: [], excerpt, excerptAt: second(input.excerptAt), advice } };
    }

    // Every mandatory criterion judged exactly once.
    const byId = new Map(ctx.mandatory.map((c) => [c.id, c]));
    const seen = new Set<string>();
    const snapshot: CriterionSnapshot[] = [];
    for (const j of input.criteria ?? []) {
        const c = byId.get(j.criterionId);
        if (!c) {
            errors.push("Un critère jugé n'appartient pas à la version de grille de ce RDV.");
            continue;
        }
        if (seen.has(c.id)) {
            errors.push(`Le critère « ${c.label} » est jugé deux fois.`);
            continue;
        }
        if (!CRITERION_CHECKS.includes(j.check)) {
            errors.push(`Le critère « ${c.label} » n'a pas de jugement valide.`);
            continue;
        }
        seen.add(c.id);
        const note = clean(j.note);
        if (note && note.length > NOTE_MAX) errors.push(`La note du critère « ${c.label} » dépasse ${NOTE_MAX} caractères.`);
        const at = second(j.atSecond);
        snapshot.push({ criterionId: c.id, label: c.label, check: j.check, ...(note ? { note } : {}), ...(at !== null ? { atSecond: at } : {}) });
    }
    const missing = ctx.mandatory.filter((c) => !seen.has(c.id));
    if (missing.length) errors.push(`Jugez chaque critère obligatoire : ${missing.map((c) => `« ${c.label} »`).join(", ")}.`);

    const notMet = snapshot.filter((s) => s.check !== "MET");
    if (verdict === "VALIDATED" && notMet.length) errors.push("Un RDV ne peut être validé que si chaque critère obligatoire est conforme.");
    if (verdict === "TO_COMPLETE" && notMet.length === 0) errors.push("« À compléter » : indiquez le critère à confirmer par un rappel.");
    if (verdict === "NOT_VALIDATED" && !excerpt) errors.push("Citez l'extrait de l'appel qui fonde la décision.");
    if (verdict !== "VALIDATED" && !advice) errors.push("Écrivez un conseil pour le SDR.");

    // Order the snapshot like the grille, so every screen reads it the same way.
    const order = new Map(ctx.mandatory.map((c, i) => [c.id, i]));
    snapshot.sort((a, b) => (order.get(a.criterionId) ?? 0) - (order.get(b.criterionId) ?? 0));

    return errors.length
        ? { ok: false, errors }
        : { ok: true, review: { verdict, reason: verdict === "VALIDATED" ? null : reason, criteria: snapshot, excerpt, excerptAt: second(input.excerptAt), advice } };
}

/** What a decision writes on the Action (the field the rest of the app reads). */
export function confirmationFor(verdict: SasVerdictValue): { confirmationStatus: "CONFIRMED" | "PENDING" | "CANCELLED"; cancellationReason: string | null } {
    if (verdict === "VALIDATED") return { confirmationStatus: "CONFIRMED", cancellationReason: null };
    if (verdict === "NOT_VALIDATED") return { confirmationStatus: "CANCELLED", cancellationReason: SAS_CANCELLATION_REASON };
    return { confirmationStatus: "PENDING", cancellationReason: null };
}

// ── Rounds, attempts, appeal, second reviewer ─────────────────────────

/**
 * One stored decision. Within a round, each « à compléter » that comes back to
 * the sas is followed by a new attempt (1, 2, 3…): nothing is overwritten.
 */
export type ReviewRow = { round: number; attempt?: number; verdict: SasVerdictValue; reviewerId: string; createdAt: Date; completedAt?: Date | null };
export type AppealRow = { requestedById: string; requestedAt: Date; decidedAt: Date | null } | null;

const attemptOf = (r: { attempt?: number }) => r.attempt ?? 1;

/** The latest attempt of a round, or null. */
export function latestOfRound<T extends { round: number; attempt?: number }>(reviews: T[], round: number): T | null {
    let best: T | null = null;
    for (const r of reviews) if (r.round === round && (!best || attemptOf(r) > attemptOf(best))) best = r;
    return best;
}

/** Every decision in order: round, then attempt. */
export function sortReviews<T extends { round: number; attempt?: number }>(reviews: T[]): T[] {
    return [...reviews].sort((a, b) => a.round - b.round || attemptOf(a) - attemptOf(b));
}

/**
 * Which listening and attempt a new decision is, or why none can be written now.
 * After a « à compléter », the next decision of round 1 is a new attempt.
 */
export function nextRound(reviews: ReviewRow[], appeal: AppealRow): { round: 1 | 2; attempt: number } | { refusal: string } {
    const r1 = latestOfRound(reviews, 1);
    const r2 = latestOfRound(reviews, 2);
    if (r2) return { refusal: "La seconde écoute a eu lieu : la décision est définitive." };
    if (!r1) return { round: 1, attempt: 1 };
    if (r1.verdict === "TO_COMPLETE") return { round: 1, attempt: attemptOf(r1) + 1 };
    if (r1.verdict === "VALIDATED") return { refusal: "Ce RDV est déjà validé." };
    if (appeal && !appeal.decidedAt) return { round: 2, attempt: 1 };
    return { refusal: "Ce RDV est non validé ; le SDR n'a pas demandé de seconde écoute." };
}

/** The second listening is done by someone else than the first. */
export function refuseSecondReviewer(firstReviewerId: string | null | undefined, reviewerId: string): string | null {
    return firstReviewerId && firstReviewerId === reviewerId
        ? "La seconde écoute doit être faite par une autre personne que la première."
        : null;
}

/** Whether the SDR may ask for a second listening now; null when they may. */
export function refuseAppeal(input: {
    requesterId: string;
    meetingSdrId: string;
    reviews: ReviewRow[];
    appeal: AppealRow;
    now: Date;
    holidays: ReadonlySet<string>;
}): string | null {
    if (input.requesterId !== input.meetingSdrId) return "Seul le SDR qui a pris ce RDV peut demander une seconde écoute.";
    if (input.appeal) return "Une seconde écoute a déjà été demandée pour ce RDV.";
    const r1 = latestOfRound(input.reviews, 1);
    if (!r1 || r1.verdict !== "NOT_VALIDATED" || latestOfRound(input.reviews, 2)) {
        return "Une seconde écoute se demande sur un RDV non validé à la première écoute.";
    }
    if (input.now.getTime() > appealWindowEnd(r1.createdAt, input.holidays).getTime()) {
        return `Le délai de ${APPEAL_WINDOW_WORKING_DAYS} jours ouvrés pour demander une seconde écoute est passé.`;
    }
    return null;
}

export const COMPLETION_NOTE_MAX = 500;

/**
 * Whether the SDR may say « J'ai complété » now; null when they may.
 * Only on the standing « à compléter », once, within its working day.
 */
export function refuseCompletion(input: {
    requesterId: string;
    meetingSdrId: string;
    reviews: ReviewRow[];
    note: string;
    now: Date;
    holidays: ReadonlySet<string>;
}): string | null {
    if (input.requesterId !== input.meetingSdrId) return "Seul le SDR qui a pris ce RDV peut le compléter.";
    const r1 = latestOfRound(input.reviews, 1);
    if (!r1 || r1.verdict !== "TO_COMPLETE" || latestOfRound(input.reviews, 2)) return "Ce RDV n'est pas « à compléter ».";
    if (r1.completedAt) return "Vous avez déjà indiqué avoir complété ce RDV : il est de retour au sas.";
    if (input.now.getTime() > toCompleteDue(r1.createdAt, input.holidays).getTime()) {
        return "Le jour ouvré pour compléter est passé : le RDV est de retour au sas.";
    }
    const note = input.note.trim();
    if (!note) return "Dites en une phrase ce que le rappel a confirmé.";
    if (note.length > COMPLETION_NOTE_MAX) return `La note dépasse ${COMPLETION_NOTE_MAX} caractères.`;
    return null;
}

/**
 * A « non validé » is final after the second listening, or once the appeal
 * window closed without a request. Only then does the chef de mission choose
 * what to tell the prospect.
 */
export function isFinalNotValidated(reviews: ReviewRow[], appeal: AppealRow, now: Date, holidays: ReadonlySet<string>): boolean {
    const r2 = latestOfRound(reviews, 2);
    if (r2) return r2.verdict === "NOT_VALIDATED";
    const r1 = latestOfRound(reviews, 1);
    if (!r1 || r1.verdict !== "NOT_VALIDATED" || appeal) return false;
    return now.getTime() > appealWindowEnd(r1.createdAt, holidays).getTime();
}

/** The decision that stands: the latest attempt of round 2 when there is one, else of round 1. */
export function standingReview<T extends { round: number; attempt?: number }>(reviews: T[]): T | null {
    return latestOfRound(reviews, 2) ?? latestOfRound(reviews, 1);
}

// ── Queue ──────────────────────────────────────────────────────────────

/** `priority`: completed by the SDR after a « à compléter »: back at the top of the queue. */
export type QueueItem = { id: string; bookedAt: Date; meetingAt: Date | null; enteredAt?: Date; priority?: boolean };

/** Completed « à compléter » first, then the earliest decision due, then the oldest booking. */
export function sortQueue<T extends QueueItem>(items: T[], holidays: ReadonlySet<string>): Array<T & { due: Date }> {
    return items
        .map((it) => ({ ...it, due: decisionDue(it.enteredAt ?? it.bookedAt, it.meetingAt, holidays) }))
        .sort(
            (a, b) =>
                Number(!!b.priority) - Number(!!a.priority) ||
                a.due.getTime() - b.due.getTime() ||
                a.bookedAt.getTime() - b.bookedAt.getTime() ||
                a.id.localeCompare(b.id),
        );
}

/** Age in minutes of the oldest meeting waiting, or null when the queue is empty. */
export function oldestAgeMinutes(items: Array<{ bookedAt: Date }>, now: Date): number | null {
    if (!items.length) return null;
    const oldest = Math.min(...items.map((i) => i.bookedAt.getTime()));
    return Math.max(0, Math.floor((now.getTime() - oldest) / 60_000));
}

/** "3 h 20", "2 j 4 h": the age shown on the queue. */
export function formatAge(minutes: number | null): string {
    if (minutes === null) return "—";
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    if (h < 24) return `${h} h ${String(minutes % 60).padStart(2, "0")}`;
    return `${Math.floor(h / 24)} j ${h % 24} h`;
}

// ── Follow-up of a final « non validé » ────────────────────────────────

export const FOLLOW_UPS = ["COURTEOUS_MESSAGE", "HAND_OVER"] as const;
export type FollowUp = (typeof FOLLOW_UPS)[number];

export const FOLLOW_UP_LABELS: Record<FollowUp, string> = {
    COURTEOUS_MESSAGE: "Message courtois au prospect, au nom du client",
    HAND_OVER: "Remettre au client comme contact à suivre, non facturé",
};

export const FOLLOW_UP_MESSAGE_MAX = 5000;

/**
 * Checks the follow-up the chef de mission records on a final « non validé ».
 * COURTEOUS_MESSAGE keeps the message as edited (sent by them, never by the engine);
 * HAND_OVER records the choice only.
 */
export function validateFollowUp(input: { followUp: FollowUp; message?: string | null }): { ok: true; followUp: FollowUp; message: string | null } | { ok: false; error: string } {
    if (!FOLLOW_UPS.includes(input.followUp)) return { ok: false, error: "Suite inconnue." };
    if (input.followUp === "HAND_OVER") return { ok: true, followUp: "HAND_OVER", message: null };
    const message = (input.message ?? "").trim();
    if (!message) return { ok: false, error: "Écrivez le message au prospect." };
    if (message.length > FOLLOW_UP_MESSAGE_MAX) return { ok: false, error: `Le message dépasse ${FOLLOW_UP_MESSAGE_MAX} caractères.` };
    return { ok: true, followUp: "COURTEOUS_MESSAGE", message };
}

/** Whether a follow-up can be recorded now; null when it can. Once per meeting. */
export function refuseFollowUp(input: { reviews: ReviewRow[]; appeal: AppealRow; alreadyRecorded: boolean; now: Date; holidays: ReadonlySet<string> }): string | null {
    if (input.alreadyRecorded) return "La suite est déjà enregistrée pour ce RDV.";
    if (!isFinalNotValidated(input.reviews, input.appeal, input.now, input.holidays)) {
        return "La suite se choisit quand le « non validé » est définitif : après la seconde écoute, ou une fois passé le délai pour la demander.";
    }
    return null;
}

/**
 * Draft of the courteous message to the prospect, written in the client's name.
 * Never sent by the engine on its own: the chef de mission reads it, edits it and sends it.
 */
export function courteousMessageDraft(input: {
    prospectFirstName?: string | null;
    prospectLastName?: string | null;
    clientName: string;
    meetingAt?: Date | null;
    senderName?: string | null;
}): { subject: string; body: string } {
    const name = [input.prospectFirstName, input.prospectLastName].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
    const when = input.meetingAt
        ? ` prévu le ${input.meetingAt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" })}`
        : "";
    const signature = [clean(input.senderName), input.clientName.trim()].filter(Boolean).join("\n");
    return {
        subject: `Notre échange : ${input.clientName.trim()}`,
        body: [
            name ? `Bonjour ${name},` : "Bonjour,",
            "",
            `Merci pour le temps que vous nous avez accordé lors de notre récent échange. Après réflexion de notre côté, nous préférons ne pas maintenir le rendez-vous${when} : nous ne voulons pas vous solliciter si le moment n'est pas le bon.`,
            "",
            "Nous restons bien sûr à votre disposition si vous souhaitez reprendre contact.",
            "",
            "Bien cordialement,",
            signature,
        ].join("\n"),
    };
}
