// ============================================
// WHAT COUNTS IN AN SDR'S OWN FIGURES — one definition for « Mes stats »
// (/api/sdr/my-stats), the SDR home (/api/sdr/stats), the quick-access cards
// (/api/sdr/quick-access) and the call pace (lib/sdr-pace/server.ts).
//
//   Appel            an Action on the CALL channel that a phone call produced.
//                    Rows written without a call (bulk « Hors cible », imported
//                    RDV: note starting with NO_CALL_PREFIX) are not appels.
//   Joint            an appel whose result means somebody was reached
//                    (isJoinedResult of lib/stats/metrics). A count of calls.
//   Personne jointe  a distinct contact reached, or the company when the call
//                    named no contact. A count of people, never of calls.
//   RDV gardé        result MEETING_BOOKED and confirmationStatus not CANCELLED.
//                    Both cancellations are out: MEETING_CANCELLED (the SDR
//                    cancelled it) and confirmationStatus CANCELLED (refused at
//                    the SAS).
//   RDV pris         a RDV gardé on ANY channel: a RDV booked by email is still a
//                    RDV. Calls count the CALL channel only. An imported RDV was
//                    not « pris » by the SDR in the period, so the SDR's counts
//                    leave it out; the list of upcoming RDV (quick-access) keeps
//                    it, it is a real meeting.
//
// Rates never mix units: joints / appels (calls over calls), personnes passées
// en RDV / personnes jointes (people over people).
// ============================================

import type { Prisma } from "@prisma/client";

export function isKeptMeeting(a: { result: string; confirmationStatus?: string | null }): boolean {
    return a.result === "MEETING_BOOKED" && a.confirmationStatus !== "CANCELLED";
}

/** Prisma side of isKeptMeeting. */
export function keptMeetingWhere(): Prisma.ActionWhereInput {
    return { result: "MEETING_BOOKED", confirmationStatus: { not: "CANCELLED" } };
}

/** One person: the contact, else the company the action was logged on; null when neither is known. */
export function personKey(contactId: string | null | undefined, companyId: string | null | undefined): string | null {
    if (contactId) return `contact:${contactId}`;
    if (companyId) return `company:${companyId}`;
    return null;
}
