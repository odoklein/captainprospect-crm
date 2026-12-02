// "Introuvable dans la base" — when a number exists in the CRM but the SDR's
// queue does not show it, say why instead of leaving an empty table.
// Pure rules over the candidates of lib/incoming-calls/caller-lookup.

export type NotInQueueReason = "excluded" | "mission_inactive" | "not_planned" | "paused_or_filtered";

export interface NotInQueueCandidate {
    contactId: string | null;
    callerName: string | null;
    companyName: string;
    missionId: string | null;
    missionName: string | null;
    listName: string | null;
    missionActive: boolean;
    excluded: boolean;
}

export interface NotInQueueHit {
    /** Person's name, else the company (a switchboard number). */
    label: string;
    companyName: string;
    missionName: string | null;
    listName: string | null;
    reason: NotInQueueReason;
    message: string;
}

/**
 * `plannedMissionIds`: the missions the SDR may work today (null = no planning
 * rule for this role). A mission outside it is the usual reason a real prospect
 * is "not in the base" for the person who just spoke to them.
 */
export function explainNotInQueue(
    candidates: NotInQueueCandidate[],
    plannedMissionIds: string[] | null,
    limit = 3,
): NotInQueueHit[] {
    return candidates.slice(0, limit).map((c) => {
        const label = c.callerName || c.companyName;
        const where = [c.missionName, c.listName].filter(Boolean).join(" · ") || "une liste";
        let reason: NotInQueueReason;
        let message: string;
        if (c.excluded) {
            reason = "excluded";
            message = `${label} (${c.companyName}) est marquée « Ne plus contacter ».`;
        } else if (!c.missionActive) {
            reason = "mission_inactive";
            message = `${label} (${c.companyName}) est dans ${where}, mais la mission ou la liste n'est plus active.`;
        } else if (plannedMissionIds && (!c.missionId || !plannedMissionIds.includes(c.missionId))) {
            reason = "not_planned";
            message = `${label} (${c.companyName}) est dans ${where}, qui n'est pas dans votre planning du jour.`;
        } else {
            reason = "paused_or_filtered";
            message = `${label} (${c.companyName}) est dans ${where}. Vérifiez la mission et la liste choisies en haut, ou une pause de 24 h après un appel.`;
        }
        return { label, companyName: c.companyName, missionName: c.missionName, listName: c.listName, reason, message };
    });
}
