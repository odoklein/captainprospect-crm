// ============================================
// STATUTS D'APPEL — the thirteen results of a call, for every mission and client.
//
// This file is the single source of truth: the SDR picker, the queue
// priorities, the filters, the reports and the settings page all read it.
// Statuses are no longer configured per mission, per client or in the
// database (the ActionStatusDefinition table is not read any more).
//
// Nothing in the history is rewritten. An older code (RAPPEL, FAUX_NUMERO…)
// stays stored as it is, reads under the status that replaced it
// (canonicalStatus) and is found by that status's filter (codesOfStatus).
//
// Pure: safe in client components.
// ============================================

export type StatusGroupKey = "retry" | "follow" | "close";
export type StatusPriority = "CALLBACK" | "FOLLOW_UP" | "NEW" | "RETRY" | "SKIP";

export type StatusCode =
    | "NO_RESPONSE"
    | "BARRAGE_STANDARD"
    | "BAD_CONTACT"
    | "ORIENTE_AUTRE_INTERLOCUTEUR"
    | "CALLBACK_REQUESTED"
    | "INTERESTED"
    | "MEETING_BOOKED"
    | "ENVOIE_MAIL"
    | "REFUS"
    | "REFUS_CATEGORIQUE"
    | "HORS_CIBLE"
    | "GERE_PAR_SIEGE"
    | "NUMERO_KO";

export interface CallStatus {
    /** Stored in Action.result (a value of the ActionResult enum). */
    code: StatusCode;
    label: string;
    /** When to pick it, in a few words. */
    when: string;
    /** What the CRM does once it is saved. */
    then: string;
    group: StatusGroupKey;
    /** Keyboard key in the call panel (a digit, or a letter past the tenth). */
    key: string;
    color: string;
    requiresNote: boolean;
    priorityLabel: StatusPriority;
    priorityOrder: number;
    triggersOpportunity: boolean;
    triggersCallback: boolean;
    /** Proposes « ne plus contacter », at this level. */
    exclusionTarget: "COMPANY" | "CONTACT" | null;
    /** Family code in the reports. */
    reportCategory: string;
    /** Older codes that read under this status. */
    absorbs: readonly string[];
    /** One-tap reasons that fill the note. */
    reasons: readonly string[];
}

export const STATUS_GROUPS: readonly { key: StatusGroupKey; label: string; hint: string }[] = [
    { key: "retry", label: "À retenter", hint: "Décideur pas joint" },
    { key: "follow", label: "À suivre", hint: "Il y a une suite" },
    { key: "close", label: "À clore", hint: "Sort de la file" },
];

/** In display order. The key follows the order: 1 to 9, then 0, then M (mauvais interlocuteur), O (orienté) and S (siège). */
export const CALL_STATUSES: readonly CallStatus[] = [
    {
        code: "NO_RESPONSE",
        label: "Pas de réponse",
        when: "Ça sonne, répondeur ou occupé",
        then: "Revient dans la file après la pause.",
        group: "retry",
        key: "1",
        color: "#94a3b8",
        requiresNote: false,
        priorityLabel: "RETRY",
        priorityOrder: 4,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "NO_RESPONSE",
        absorbs: [],
        reasons: [],
    },
    {
        code: "BARRAGE_STANDARD",
        label: "Barrage",
        when: "Le standard ou la secrétaire filtre l'appel",
        then: "La société reste à appeler. Notez le bon contact si vous l'avez.",
        group: "retry",
        key: "2",
        color: "#8b5cf6",
        requiresNote: false,
        priorityLabel: "RETRY",
        priorityOrder: 4,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: ["BARRAGE_SECRETAIRE"],
        reasons: [],
    },
    {
        // The person on screen is not the right one: they leave the queue, the
        // company is still called. Without a person on screen the call panel
        // logs « Barrage » instead, so the company does not leave the queue.
        code: "BAD_CONTACT",
        label: "Mauvais interlocuteur",
        when: "Joint, mais ce n'est pas la bonne personne",
        then: "Cette personne sort de la file, la société reste à appeler. Ajoutez le bon contact si vous l'avez.",
        group: "retry",
        key: "M",
        color: "#c026d3",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: ["MAUVAIS_INTERLOCUTEUR"],
        reasons: [],
    },
    {
        // Anti-doublon §5: the call names who to talk to. The SDR must pick an
        // existing contact, add one, or say it is still to be found; the one
        // picked becomes the company's main contact in the mission.
        code: "ORIENTE_AUTRE_INTERLOCUTEUR",
        label: "Orienté vers un autre interlocuteur",
        when: "On vous donne le nom de la bonne personne",
        then: "Le contact indiqué devient le contact principal et passe en tête de file.",
        group: "retry",
        key: "O",
        color: "#7c3aed",
        requiresNote: false,
        priorityLabel: "RETRY",
        priorityOrder: 4,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: [],
        reasons: [],
    },
    {
        code: "CALLBACK_REQUESTED",
        label: "Rappel",
        when: "Il faut le rappeler à une date",
        then: "Revient dans vos rappels le jour choisi.",
        group: "follow",
        key: "3",
        color: "#d97706",
        requiresNote: true,
        priorityLabel: "CALLBACK",
        priorityOrder: 1,
        triggersOpportunity: false,
        triggersCallback: true,
        exclusionTarget: null,
        reportCategory: "CALLBACK_REQUESTED",
        absorbs: ["RAPPEL", "RELANCE"],
        reasons: ["Demande à être rappelé", "En réunion", "En congé", "Décision plus tard"],
    },
    {
        code: "INTERESTED",
        label: "Intéressé / à suivre",
        when: "Intérêt ou projet, sans RDV pour l'instant",
        then: "Crée l'opportunité et passe devant dans la file.",
        group: "follow",
        key: "4",
        color: "#0d9488",
        requiresNote: true,
        priorityLabel: "FOLLOW_UP",
        priorityOrder: 2,
        triggersOpportunity: true,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "INTERESTED",
        absorbs: ["PROJET_A_SUIVRE"],
        reasons: [],
    },
    {
        code: "MEETING_BOOKED",
        label: "RDV pris",
        when: "Un créneau est accepté",
        then: "Ouvre la prise de rendez-vous.",
        group: "follow",
        key: "5",
        color: "#059669",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: true,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "MEETING_BOOKED",
        absorbs: [],
        reasons: [],
    },
    {
        code: "ENVOIE_MAIL",
        label: "Envoi mail",
        when: "Veut recevoir un email ou une doc",
        then: "Ouvre l'email à écrire et à envoyer.",
        group: "follow",
        key: "6",
        color: "#0284c7",
        requiresNote: true,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: ["MAIL_DOC", "MAIL_UNIQUEMENT"],
        reasons: [],
    },
    {
        code: "REFUS",
        label: "Pas intéressé",
        when: "Joint, et c'est non",
        then: "Sort de la file de cette mission.",
        group: "close",
        key: "7",
        color: "#e11d48",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "DISQUALIFIED",
        absorbs: ["REFUS_ARGU", "NOT_INTERESTED"],
        reasons: ["Pas de besoin", "Déjà équipé", "Pas de budget", "Pas le moment"],
    },
    {
        code: "REFUS_CATEGORIQUE",
        label: "Ne plus appeler",
        when: "Demande à ne plus être contacté",
        then: "Propose le blocage : ne revient pas, même après un nouvel import.",
        group: "close",
        key: "8",
        color: "#9f1239",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: "COMPANY",
        reportCategory: "DISQUALIFIED",
        absorbs: [],
        reasons: [],
    },
    {
        code: "HORS_CIBLE",
        label: "Hors cible",
        when: "Ne correspond pas aux critères",
        then: "Sort de la file de cette mission.",
        group: "close",
        key: "9",
        color: "#78716c",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "DISQUALIFIED",
        absorbs: ["DISQUALIFIED"],
        reasons: ["Secteur", "Taille", "Zone géographique", "Société fermée"],
    },
    {
        code: "GERE_PAR_SIEGE",
        label: "Géré par le siège",
        when: "La décision se prend au siège ou au groupe",
        then: "Sort de la file. Notez le siège ou le bon contact si on vous l'a donné.",
        group: "close",
        key: "S",
        color: "#6366f1",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: [],
        reasons: [],
    },
    {
        code: "NUMERO_KO",
        label: "Numéro invalide",
        when: "Faux numéro ou non attribué",
        then: "Sort de la file et le numéro est retiré de la fiche.",
        group: "close",
        key: "0",
        color: "#475569",
        requiresNote: false,
        priorityLabel: "SKIP",
        priorityOrder: 999,
        triggersOpportunity: false,
        triggersCallback: false,
        exclusionTarget: null,
        reportCategory: "OTHER",
        absorbs: ["FAUX_NUMERO", "INVALIDE"],
        reasons: [],
    },
];

/**
 * Results that are not a choice in the call panel: the CRM writes them itself
 * (email sent, RDV cancelled, duplicate) or the LinkedIn screen does.
 */
export const OTHER_RESULTS: Readonly<Record<string, { label: string; color: string; priorityLabel: StatusPriority; priorityOrder: number; triggersOpportunity: boolean }>> = {
    MEETING_CANCELLED: { label: "RDV annulé", color: "#ea580c", priorityLabel: "RETRY", priorityOrder: 4, triggersOpportunity: false },
    MAIL_ENVOYE: { label: "Mail envoyé", color: "#38bdf8", priorityLabel: "SKIP", priorityOrder: 999, triggersOpportunity: false },
    DOUBLON: { label: "Doublon", color: "#94a3b8", priorityLabel: "SKIP", priorityOrder: 999, triggersOpportunity: false },
    CONNECTION_SENT: { label: "Demande de connexion envoyée", color: "#0a66c2", priorityLabel: "SKIP", priorityOrder: 999, triggersOpportunity: false },
    MESSAGE_SENT: { label: "Message envoyé", color: "#0a66c2", priorityLabel: "SKIP", priorityOrder: 999, triggersOpportunity: false },
    REPLIED: { label: "A répondu", color: "#057642", priorityLabel: "FOLLOW_UP", priorityOrder: 2, triggersOpportunity: true },
};

export const LINKEDIN_STATUS_CODES = ["CONNECTION_SENT", "MESSAGE_SENT", "REPLIED"] as const;

/** « Mauvais interlocuteur »: this person leaves the queue while the company is still called. */
export const WRONG_PERSON_CODE = "BAD_CONTACT";

const BY_CODE: ReadonlyMap<string, CallStatus> = new Map(CALL_STATUSES.map((s) => [s.code, s]));
const REPLACED_BY: ReadonlyMap<string, StatusCode> = new Map(CALL_STATUSES.flatMap((s) => s.absorbs.map((old) => [old, s.code] as const)));

/** The status that replaced an older code; any other code comes back as it is. */
export function canonicalStatus(code: string): string {
    return REPLACED_BY.get(code) ?? code;
}

/** One of the call statuses, from its own code or from a code it replaced. */
export function callStatus(code: string | null | undefined): CallStatus | null {
    return code ? BY_CODE.get(canonicalStatus(code)) ?? null : null;
}

/** Every stored code a filter on this status must match, itself included. */
export function codesOfStatus(code: string): string[] {
    const canonical = canonicalStatus(code);
    return [canonical, ...(BY_CODE.get(canonical)?.absorbs ?? [])];
}

/** The code to store for what a screen (or an older client) sent; null when it is not a result one can log. */
export function loggableCode(code: string): string | null {
    if (code === "MAIL_ENVOYE" || (LINKEDIN_STATUS_CODES as readonly string[]).includes(code)) return code;
    const canonical = canonicalStatus(code);
    return BY_CODE.has(canonical) ? canonical : null;
}

export function statusLabel(code: string): string {
    const label = callStatus(code)?.label ?? OTHER_RESULTS[code]?.label;
    if (label) return label;
    const s = code.toLowerCase().replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
}

export function statusColor(code: string): string | null {
    return callStatus(code)?.color ?? OTHER_RESULTS[code]?.color ?? null;
}

/** Label of every stored code, older ones under the status that replaced them. */
export const RESULT_LABELS: Record<string, string> = Object.fromEntries([
    ...CALL_STATUSES.flatMap((s) => [s.code, ...s.absorbs].map((code) => [code, s.label])),
    ...Object.entries(OTHER_RESULTS).map(([code, r]) => [code, r.label]),
]);

/** Options of a « Statut » filter: one line per status, never two with the same name. */
export const STATUS_FILTER_OPTIONS: readonly { value: string; label: string }[] = [
    ...CALL_STATUSES.map((s) => ({ value: s.code as string, label: s.label })),
    ...Object.entries(OTHER_RESULTS).map(([value, r]) => ({ value, label: r.label })),
];

/** Adds up counts by status: RAPPEL and RELANCE land in « Rappel ». */
export function foldStatusCounts(counts: Readonly<Record<string, number>>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [code, n] of Object.entries(counts)) {
        const c = canonicalStatus(code);
        out[c] = (out[c] ?? 0) + n;
    }
    return out;
}
