// ============================================
// RDV COUNTS — what « un RDV » means in a number, for every screen.
//
// Every RDV figure (SDR stats, manager screens, client portal, reports, the
// API, billing, primes) uses one of these, never its own filter:
//
//   pris        booked and not refused or cancelled (production: SDR, manager)
//   valides     validated by the SAS: what the client sees and is told about
//   retenus     validated, minus reported absences: what is invoiced and what
//               pays an SDR prime (decision of 14 Dec 2026)
//   aVenir      booked or validated, slot still to come (agendas, reminders)
//   tenus       held: feedback given, or validated with the slot over 48 h ago
//               and no feedback (« tenu non confirmé »)
//
// Repeat saves are cancelled at the source (lib/meetings/sameRdv.ts and the
// 20261214120000 migration), so a count never sees them.
//
// Dates: `pris`, `valides` and `retenus` are dated by booking (Action.createdAt);
// `aVenir` and `tenus` by slot (Action.callbackDate). Days are Paris days: use
// lib/period helpers for the range, never setHours on the server.
// ============================================

import type { Prisma } from "@prisma/client";
import { meetingStatusWhere, type MeetingStatus } from "./status";

export type RdvCount = "pris" | "valides" | "retenus" | "aVenir" | "tenus";

export const RDV_COUNT_STATUSES: Record<RdvCount, readonly MeetingStatus[]> = {
    pris: ["BOOKED", "CONFIRMED", "HELD", "NO_SHOW", "CLOSED"],
    valides: ["CONFIRMED", "HELD", "NO_SHOW", "CLOSED"],
    retenus: ["CONFIRMED", "HELD"],
    aVenir: ["BOOKED", "CONFIRMED"],
    tenus: ["HELD", "CONFIRMED"],
};

export const RDV_COUNT_LABEL: Record<RdvCount, string> = {
    pris: "RDV pris",
    valides: "RDV validés",
    retenus: "RDV retenus",
    aVenir: "RDV à venir",
    tenus: "RDV tenus",
};

/** One line under a figure: what it counts. */
export const RDV_COUNT_HINT: Record<RdvCount, string> = {
    pris: "Pris sur la période, hors refusés et annulés",
    valides: "Validés par le SAS, datés de leur prise",
    retenus: "Validés, sans les absences signalées",
    aVenir: "Réservés ou validés, créneau à venir",
    tenus: "Créneau passé, tenus ou sans retour depuis 48 h",
};

/** A feedback-less validated RDV counts as held this long after its slot. */
export const HELD_WITHOUT_FEEDBACK_MS = 48 * 60 * 60 * 1000;

/** Prisma filter for one count. `now` only matters for aVenir and tenus. */
export function rdvWhere(kind: RdvCount, now: Date = new Date()): Prisma.ActionWhereInput {
    switch (kind) {
        case "aVenir":
            return { AND: [meetingStatusWhere(RDV_COUNT_STATUSES.aVenir), { callbackDate: { gte: now } }] };
        case "tenus":
            return {
                OR: [
                    meetingStatusWhere(["HELD"]),
                    { AND: [meetingStatusWhere(["CONFIRMED"]), { callbackDate: { lt: new Date(now.getTime() - HELD_WITHOUT_FEEDBACK_MS) } }] },
                ],
            };
        default:
            return meetingStatusWhere(RDV_COUNT_STATUSES[kind]);
    }
}

/**
 * SQL condition for one count, for raw queries. `a` is the "Action" alias and
 * `f` a LEFT JOIN "MeetingFeedback" f ON f."actionId" = a.id. `nowParam` is
 * the SQL for the reference time (a $n placeholder or now()).
 */
export function rdvSql(kind: RdvCount, a = "a", f = "f", nowParam = "now()"): string {
    const validated = `${a}."result" = 'MEETING_BOOKED' AND ${a}."confirmationStatus" = 'CONFIRMED'`;
    const noShow = `${f}."outcome" = 'NO_SHOW'`;
    switch (kind) {
        case "pris":
            return `(${a}."result" = 'MEETING_BOOKED' AND ${a}."confirmationStatus" IN ('PENDING', 'CONFIRMED'))`;
        case "valides":
            return `(${validated})`;
        case "retenus":
            return `(${validated} AND (${f}."outcome" IS NULL OR NOT (${noShow})))`;
        case "aVenir":
            return `(${a}."result" = 'MEETING_BOOKED' AND (${a}."confirmationStatus" = 'PENDING' OR (${validated} AND ${f}."outcome" IS NULL)) AND ${a}."callbackDate" >= ${nowParam})`;
        case "tenus":
            return `(${validated} AND (${f}."outcome" IN ('POSITIVE', 'NEUTRAL', 'NEGATIVE') OR (${f}."outcome" IS NULL AND ${a}."callbackDate" < ${nowParam} - interval '48 hours')))`;
    }
}
