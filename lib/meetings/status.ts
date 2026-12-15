// ============================================
// RDV STATUS — the one status of a booked meeting, for every screen.
//
// An RDV is an Action (result MEETING_BOOKED or MEETING_CANCELLED). Its status
// is read from three stored facts: the result, the SAS confirmation and the
// client's feedback. This file is the only place that says how:
//
//   BOOKED     Réservé    booked, waiting for the SAS
//   CONFIRMED  Validé     validated, the client knows it, no feedback yet
//   REFUSED    Refusé     refused by the SAS before the client heard of it
//   CANCELLED  Annulé     cancelled (by mistake, by the client, replaced, duplicate…)
//   HELD       Tenu       took place (positive, neutral or negative feedback)
//   NO_SHOW    Absent     the prospect did not come; to call back
//   CLOSED     Clos       an absence given up (out of scope)
//
// Writes go through lib/meetings/lifecycle.ts, which stores each status with
// legacyWriteFor() so that the three facts never contradict each other.
// Counting goes through lib/meetings/count.ts.
//
// Pure: safe in client components.
// ============================================

import type { Prisma } from "@prisma/client";

export const MEETING_STATUSES = ["BOOKED", "CONFIRMED", "REFUSED", "CANCELLED", "HELD", "NO_SHOW", "CLOSED"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const MEETING_STATUS_LABEL: Record<MeetingStatus, string> = {
    BOOKED: "Réservé",
    CONFIRMED: "Validé",
    REFUSED: "Refusé",
    CANCELLED: "Annulé",
    HELD: "Tenu",
    NO_SHOW: "Absent",
    CLOSED: "Clos",
};

/** cancellationReason of a SAS refusal. */
export const SAS_REFUSED_REASON = "sas_refused";

export const MEETING_RESULTS = ["MEETING_BOOKED", "MEETING_CANCELLED"] as const;

export interface MeetingFacts {
    result: string;
    confirmationStatus: string | null;
    confirmedAt?: Date | string | null;
    cancellationReason?: string | null;
    meetingFeedback?: { outcome: string; outOfScopeAt?: Date | string | null } | null;
}

/** The status of an RDV; null for an action that is not an RDV. */
export function meetingStatusOf(a: MeetingFacts): MeetingStatus | null {
    if (a.result === "MEETING_CANCELLED") return a.cancellationReason === SAS_REFUSED_REASON ? "REFUSED" : "CANCELLED";
    if (a.result !== "MEETING_BOOKED") return null;
    if (a.confirmationStatus === "CANCELLED") return a.confirmedAt ? "CANCELLED" : "REFUSED";
    if (a.confirmationStatus === "PENDING" || !a.confirmationStatus) return "BOOKED";
    const f = a.meetingFeedback;
    if (!f) return "CONFIRMED";
    if (f.outcome === "NO_SHOW") return f.outOfScopeAt ? "CLOSED" : "NO_SHOW";
    return "HELD";
}

/** The client knows about the RDV: they were told when it was validated. */
export function clientKnows(s: MeetingStatus | null): boolean {
    return s === "CONFIRMED" || s === "HELD" || s === "NO_SHOW" || s === "CLOSED";
}

/** Still to happen or to be decided on: what a new booking of the same prospect moves. */
export function isOpen(s: MeetingStatus | null): boolean {
    return s === "BOOKED" || s === "CONFIRMED";
}

// ── Prisma filters ──────────────────────────────────────────────────────────

const BOOKED_ROW = { result: "MEETING_BOOKED" } as const;
const VALIDATED_ROW = { result: "MEETING_BOOKED", confirmationStatus: "CONFIRMED" } as const;

const WHERE: Record<MeetingStatus, Prisma.ActionWhereInput> = {
    BOOKED: { ...BOOKED_ROW, confirmationStatus: "PENDING" },
    CONFIRMED: { ...VALIDATED_ROW, meetingFeedback: { is: null } },
    HELD: { ...VALIDATED_ROW, meetingFeedback: { is: { outcome: { in: ["POSITIVE", "NEUTRAL", "NEGATIVE"] } } } },
    NO_SHOW: { ...VALIDATED_ROW, meetingFeedback: { is: { outcome: "NO_SHOW", outOfScopeAt: null } } },
    CLOSED: { ...VALIDATED_ROW, meetingFeedback: { is: { outcome: "NO_SHOW", outOfScopeAt: { not: null } } } },
    REFUSED: {
        OR: [
            { result: "MEETING_CANCELLED", cancellationReason: SAS_REFUSED_REASON },
            { ...BOOKED_ROW, confirmationStatus: "CANCELLED", confirmedAt: null },
        ],
    },
    CANCELLED: {
        OR: [
            { result: "MEETING_CANCELLED", OR: [{ cancellationReason: null }, { cancellationReason: { not: SAS_REFUSED_REASON } }] },
            { ...BOOKED_ROW, confirmationStatus: "CANCELLED", confirmedAt: { not: null } },
        ],
    },
};

/** Prisma filter: the RDVs in any of these statuses. */
export function meetingStatusWhere(statuses: readonly MeetingStatus[]): Prisma.ActionWhereInput {
    const set = new Set(statuses);
    // Shortcut for the usual sets, so the query stays a plain index scan.
    const validated: MeetingStatus[] = ["CONFIRMED", "HELD", "NO_SHOW", "CLOSED"];
    const parts: Prisma.ActionWhereInput[] = [];
    if (validated.every((s) => set.has(s))) {
        parts.push(VALIDATED_ROW);
        validated.forEach((s) => set.delete(s));
    }
    for (const s of set) parts.push(WHERE[s]);
    if (parts.length === 0) return { id: { in: [] } };
    return parts.length === 1 ? parts[0] : { OR: parts };
}

/**
 * SQL expression giving the status of `a` (an "Action" alias), with `f` the
 * alias of a LEFT JOIN "MeetingFeedback" f ON f."actionId" = a.id.
 */
export function meetingStatusSql(a = "a", f = "f"): string {
    return `(CASE
  WHEN ${a}."result" = 'MEETING_CANCELLED' THEN CASE WHEN ${a}."cancellationReason" = '${SAS_REFUSED_REASON}' THEN 'REFUSED' ELSE 'CANCELLED' END
  WHEN ${a}."result" = 'MEETING_BOOKED' THEN CASE
    WHEN ${a}."confirmationStatus" = 'CANCELLED' THEN CASE WHEN ${a}."confirmedAt" IS NULL THEN 'REFUSED' ELSE 'CANCELLED' END
    WHEN ${a}."confirmationStatus" = 'PENDING' THEN 'BOOKED'
    WHEN ${f}."outcome" = 'NO_SHOW' THEN CASE WHEN ${f}."outOfScopeAt" IS NULL THEN 'NO_SHOW' ELSE 'CLOSED' END
    WHEN ${f}."outcome" IS NOT NULL THEN 'HELD'
    ELSE 'CONFIRMED' END
END)`;
}

// ── Transitions ─────────────────────────────────────────────────────────────

export type MeetingActorRole = "SDR" | "BUSINESS_DEVELOPER" | "BOOKER" | "MANAGER" | "CLIENT" | "COMMERCIAL" | "SYSTEM";

const FIELD: MeetingActorRole[] = ["SDR", "BUSINESS_DEVELOPER", "BOOKER"];
const CLIENT_SIDE: MeetingActorRole[] = ["CLIENT", "COMMERCIAL"];

/**
 * Who may move an RDV from one status to another. A manager may make any
 * change except back to « Réservé »; the scheduled job only validates and
 * closes; field and client roles get what their screens offer.
 */
const ALLOWED: Partial<Record<MeetingStatus, Partial<Record<MeetingStatus, MeetingActorRole[]>>>> = {
    BOOKED: { CONFIRMED: ["SYSTEM"], CANCELLED: FIELD },
    CONFIRMED: { CANCELLED: [...FIELD, ...CLIENT_SIDE], HELD: CLIENT_SIDE, NO_SHOW: CLIENT_SIDE },
    HELD: { NO_SHOW: CLIENT_SIDE },
    NO_SHOW: { CONFIRMED: [...FIELD, "SYSTEM"], HELD: CLIENT_SIDE, CLOSED: ["SYSTEM"] },
};

export function canMoveMeeting(from: MeetingStatus | null, to: MeetingStatus, role: MeetingActorRole): boolean {
    if (from === to) return true;
    if (to === "BOOKED") return from === null;
    if (from === null) return false;
    if (role === "MANAGER") return true;
    return ALLOWED[from]?.[to]?.includes(role) ?? false;
}

/**
 * The stored facts for a status. HELD, NO_SHOW and CLOSED are validated RDVs
 * with feedback: the feedback row is written by the caller (feedback routes).
 */
export function legacyWriteFor(
    to: MeetingStatus,
    current: { confirmedAt: Date | null; confirmedById: string | null; cancellationReason: string | null },
    ctx: { actorId: string | null; reason?: string | null; now: Date },
): {
    result: "MEETING_BOOKED" | "MEETING_CANCELLED";
    confirmationStatus: "PENDING" | "CONFIRMED" | "CANCELLED";
    confirmedAt: Date | null;
    confirmedById: string | null;
    cancellationReason: string | null;
    confirmationUpdatedAt: Date;
} {
    const base = { confirmationUpdatedAt: ctx.now };
    switch (to) {
        case "BOOKED":
            return { ...base, result: "MEETING_BOOKED", confirmationStatus: "PENDING", confirmedAt: null, confirmedById: null, cancellationReason: null };
        case "REFUSED":
            return { ...base, result: "MEETING_CANCELLED", confirmationStatus: "CANCELLED", confirmedAt: null, confirmedById: current.confirmedById, cancellationReason: SAS_REFUSED_REASON };
        case "CANCELLED":
            // confirmedAt is kept: it records that the client had been told.
            return {
                ...base,
                result: "MEETING_CANCELLED",
                confirmationStatus: "CANCELLED",
                confirmedAt: current.confirmedAt,
                confirmedById: current.confirmedById,
                cancellationReason: ctx.reason && ctx.reason !== SAS_REFUSED_REASON ? ctx.reason : current.cancellationReason && current.cancellationReason !== SAS_REFUSED_REASON ? current.cancellationReason : "other",
            };
        default:
            return {
                ...base,
                result: "MEETING_BOOKED",
                confirmationStatus: "CONFIRMED",
                confirmedAt: current.confirmedAt ?? ctx.now,
                confirmedById: current.confirmedById ?? ctx.actorId,
                cancellationReason: null,
            };
    }
}
