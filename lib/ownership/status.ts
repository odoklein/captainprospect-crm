// ============================================
// ANTI-DOUBLON — the company's prospection status in a mission, and what
// happens to it when its SDR leaves. Pure: safe in client components and tests.
//
// The status is derived from the call results (lib/statuses/catalog.ts). Two
// statuses win over everything: HORS_CIBLE and REFUS_DEFINITIF block every
// contact of the company in the mission and are never overwritten by a later
// result (only a manager can reopen the company).
// ============================================

import { canonicalStatus } from "@/lib/statuses/catalog";

export type CompanyStatus =
    | "NEW"
    | "NO_RESPONSE"
    | "CALLBACK"
    | "INTERESTED"
    | "MAIL"
    | "MEETING"
    | "REFUS"
    | "CLOSED"
    | "HORS_CIBLE"
    | "REFUS_DEFINITIF";

export const COMPANY_STATUS_LABELS: Record<CompanyStatus, string> = {
    NEW: "Jamais appelée",
    NO_RESPONSE: "Pas de réponse",
    CALLBACK: "À rappeler",
    INTERESTED: "Intéressé",
    MAIL: "Demande de mail",
    MEETING: "RDV obtenu",
    REFUS: "Pas intéressé",
    CLOSED: "Géré par le siège",
    HORS_CIBLE: "Hors cible",
    REFUS_DEFINITIF: "Refus définitif",
};

/** Statuses that block every contact of the company. Used in SQL too. */
export const BLOCKING_STATUSES: readonly CompanyStatus[] = ["HORS_CIBLE", "REFUS_DEFINITIF"];

/** The code the call panel uses for « Orienté vers un autre interlocuteur ». */
export const REDIRECT_RESULT = "ORIENTE_AUTRE_INTERLOCUTEUR";

export function isBlocking(status: string | null | undefined): boolean {
    return !!status && (BLOCKING_STATUSES as readonly string[]).includes(status);
}

/** The company status a result points to; null when the result says nothing about the company (LinkedIn steps). */
export function companyStatusForResult(result: string): CompanyStatus | null {
    switch (canonicalStatus(result)) {
        case "NO_RESPONSE":
        case "BARRAGE_STANDARD":
        case "BAD_CONTACT":
        case "NUMERO_KO":
        case REDIRECT_RESULT:
            return "NO_RESPONSE";
        case "CALLBACK_REQUESTED":
            return "CALLBACK";
        case "INTERESTED":
        case "MEETING_CANCELLED":
        case "REPLIED":
            return "INTERESTED";
        case "ENVOIE_MAIL":
        case "MAIL_ENVOYE":
            return "MAIL";
        case "MEETING_BOOKED":
            return "MEETING";
        case "REFUS":
            return "REFUS";
        case "GERE_PAR_SIEGE":
            return "CLOSED";
        case "HORS_CIBLE":
        case "DISQUALIFIED":
            return "HORS_CIBLE";
        case "REFUS_CATEGORIQUE":
            return "REFUS_DEFINITIF";
        default:
            return null;
    }
}

/** Warm statuses a plain « pas de réponse » on some contact must not cool down. */
const WARM: readonly CompanyStatus[] = ["CALLBACK", "INTERESTED", "MAIL", "MEETING"];

/**
 * The status after `result` is logged on a company that was `current`.
 *  - HORS_CIBLE and REFUS_DEFINITIF never change;
 *  - a RDV stays a RDV unless it is cancelled, or the company is closed for good;
 *  - « Pas de réponse » (or a barrage, a wrong number) on one contact does not
 *    cool down a company that has a callback, an interest or a mail pending.
 */
export function nextCompanyStatus(current: string | null | undefined, result: string): string {
    const now = (current || "NEW") as CompanyStatus;
    const target = companyStatusForResult(result);
    if (!target) return now;
    if (isBlocking(now)) return now;
    if (isBlocking(target)) return target;
    if (now === "MEETING") return canonicalStatus(result) === "MEETING_CANCELLED" ? "INTERESTED" : now;
    if (target === "NO_RESPONSE" && (WARM as readonly string[]).includes(now)) return now;
    return target;
}

/** What happens to a company when its SDR leaves the mission (spec §6). */
export type ExitRoute = "pool" | "reassign_priority" | "reassign" | "keep";

export function exitRoute(status: string | null | undefined): ExitRoute {
    switch ((status || "NEW") as CompanyStatus) {
        case "NEW":
        case "NO_RESPONSE":
            return "pool";
        case "INTERESTED":
            return "reassign_priority";
        case "CALLBACK":
        case "MAIL":
            return "reassign";
        default:
            // MEETING keeps its RDV, HORS_CIBLE / REFUS_DEFINITIF stay blocked,
            // REFUS / CLOSED are out of the queue: the owner stays for the history.
            return "keep";
    }
}
