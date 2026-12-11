// ============================================
// ABSENCE STATE — one rule for « absent à rappeler », used by the server
// (GET /api/sdr/absent-rdvs, GET /api/sdr/meetings) and read by Mes RDV.
//
//   toCall          to call back: recontact asked (YES / MAYBE), mission still
//                   running, nothing logged on the prospect since the booking
//   noRecontact     the client said not to call back
//   missionStopped  the mission is paused, finished or archived
//   handled         something was logged on the prospect after the booking
//                   (a call, a new RDV): the absence has been dealt with
//   setAside        a manager put it on stand by or hors scope
//
// Pure (no Prisma): safe to import on the client and on the server.
// ============================================

export type AbsenceState = "toCall" | "noRecontact" | "missionStopped" | "handled" | "setAside";

export interface AbsenceFacts {
    outcome: string | null | undefined;
    recontactRequested: string | null | undefined;
    standByAt?: Date | string | null;
    outOfScopeAt?: Date | string | null;
    /** RDV cancelled or replaced (result MEETING_CANCELLED or confirmationStatus CANCELLED). */
    cancelled: boolean;
    missionActive: boolean;
    /** An action was logged on the same prospect after the booking. */
    handledAfter: boolean;
}

/** null when the RDV is not an absence on record. */
export function absenceState(f: AbsenceFacts): AbsenceState | null {
    if (f.outcome !== "NO_SHOW" || f.cancelled) return null;
    if (f.standByAt || f.outOfScopeAt) return "setAside";
    if (f.recontactRequested !== "YES" && f.recontactRequested !== "MAYBE") return "noRecontact";
    if (!f.missionActive) return "missionStopped";
    if (f.handledAfter) return "handled";
    return "toCall";
}

export const ABSENCE_STATE_LABELS: Record<AbsenceState, string> = {
    toCall: "À rappeler",
    noRecontact: "Ne pas recontacter",
    missionStopped: "Mission arrêtée",
    handled: "Déjà rappelé",
    setAside: "Mis de côté par un manager",
};
