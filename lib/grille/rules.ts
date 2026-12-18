// ============================================
// GRILLE RULES (pure) — what a grille must hold, who moves it, which version judges a call.
//
// The grille is the written definition of a good meeting for a mission: the
// target, three to six mandatory criteria checked by listening to the call,
// wished criteria that only enrich the meeting sheet, and exclusion reasons.
// « Hors cible » means one mandatory criterion is not met, nothing else.
//
//   DRAFT ──propose──▶ PROPOSED ──accept (client)──▶ ACCEPTED ──(next accepted)──▶ SUPERSEDED
//     ▲                   │
//     └──withdraw / request changes (client)──┘
//
// An accepted version is never edited: a change starts a new DRAFT, copied from it.
// No database here; lib/grille/service.ts applies these rules.
// ============================================

export const GRILLE_STATUSES = ["DRAFT", "PROPOSED", "ACCEPTED", "SUPERSEDED"] as const;
export type GrilleStatusValue = (typeof GRILLE_STATUSES)[number];

export const CRITERION_KINDS = ["MANDATORY", "WISHED", "EXCLUSION"] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

export const MANDATORY_MIN = 3;
export const MANDATORY_MAX = 6;
const CRITERIA_MAX = 40;
const LABEL_MAX = 300;
const GUIDANCE_MAX = 2000;
const TARGET_ITEMS_MAX = 50;
const TARGET_ITEM_MAX = 120;
const NOTE_MAX = 4000;

export type GrilleTarget = {
    sectors: string[];
    companySizes: string[];
    zones: string[];
    functions: string[];
    notes?: string;
};

export type CriterionInput = { kind: CriterionKind; label: string; guidance?: string | null };

export type GrilleDraftInput = {
    target?: Partial<GrilleTarget> | null;
    criteria: CriterionInput[];
    changeNote?: string | null;
};

export type NormalizedCriterion = { kind: CriterionKind; position: number; label: string; guidance: string | null };

export type NormalizedDraft = {
    target: GrilleTarget;
    criteria: NormalizedCriterion[];
    changeNote: string | null;
};

function cleanText(v: unknown, max: number): string {
    return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

function cleanList(v: unknown): string[] {
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of v) {
        const s = cleanText(item, TARGET_ITEM_MAX);
        const key = s.toLocaleLowerCase("fr");
        if (!s || seen.has(key)) continue;
        seen.add(key);
        out.push(s);
        if (out.length === TARGET_ITEMS_MAX) break;
    }
    return out;
}

/**
 * Trims and bounds everything, drops empty criteria, numbers positions per kind in the
 * order given. Never throws: what cannot be kept is left out, and readinessIssues says
 * what is still missing before the draft can be proposed.
 */
export function normalizeDraft(input: GrilleDraftInput): NormalizedDraft {
    const t = input.target ?? {};
    const notes = cleanText(t.notes, NOTE_MAX);
    const target: GrilleTarget = {
        sectors: cleanList(t.sectors),
        companySizes: cleanList(t.companySizes),
        zones: cleanList(t.zones),
        functions: cleanList(t.functions),
        ...(notes ? { notes } : {}),
    };
    const next: Record<CriterionKind, number> = { MANDATORY: 0, WISHED: 0, EXCLUSION: 0 };
    const criteria: NormalizedCriterion[] = [];
    for (const c of input.criteria ?? []) {
        if (!c || !(CRITERION_KINDS as readonly string[]).includes(c.kind)) continue;
        const label = cleanText(c.label, LABEL_MAX);
        if (!label) continue;
        const guidance = cleanText(c.guidance, GUIDANCE_MAX) || null;
        criteria.push({ kind: c.kind, position: next[c.kind]++, label, guidance });
        if (criteria.length === CRITERIA_MAX) break;
    }
    return { target, criteria, changeNote: cleanText(input.changeNote, NOTE_MAX) || null };
}

/** Why this draft cannot be proposed to the client yet, in French, for the screen. Empty = ready. */
export function readinessIssues(draft: NormalizedDraft): string[] {
    const issues: string[] = [];
    if (!draft.target.sectors.length) issues.push("Indiquez au moins un secteur visé.");
    if (!draft.target.functions.length) issues.push("Indiquez au moins une fonction visée.");
    const mandatory = draft.criteria.filter((c) => c.kind === "MANDATORY");
    if (mandatory.length < MANDATORY_MIN || mandatory.length > MANDATORY_MAX) {
        issues.push(`Il faut de ${MANDATORY_MIN} à ${MANDATORY_MAX} critères obligatoires (${mandatory.length} aujourd'hui).`);
    }
    for (const kind of CRITERION_KINDS) {
        const seen = new Set<string>();
        for (const c of draft.criteria.filter((x) => x.kind === kind)) {
            const key = c.label.toLocaleLowerCase("fr");
            if (seen.has(key)) {
                issues.push(`Le critère « ${c.label} » figure deux fois.`);
                break;
            }
            seen.add(key);
        }
    }
    return issues;
}

export type GrilleAction = "edit" | "propose" | "withdraw" | "requestChanges" | "accept";

/** Who may do what. The client never edits; only the client accepts. */
const ACTIONS: Record<GrilleAction, { from: GrilleStatusValue; to: GrilleStatusValue; roles: string[] }> = {
    edit: { from: "DRAFT", to: "DRAFT", roles: ["MANAGER"] },
    propose: { from: "DRAFT", to: "PROPOSED", roles: ["MANAGER"] },
    withdraw: { from: "PROPOSED", to: "DRAFT", roles: ["MANAGER"] },
    requestChanges: { from: "PROPOSED", to: "DRAFT", roles: ["CLIENT"] },
    accept: { from: "PROPOSED", to: "ACCEPTED", roles: ["CLIENT"] },
};

/** The refusal message for this move, or null when it is allowed. */
export function refuseAction(action: GrilleAction, status: GrilleStatusValue | null, role: string): string | null {
    const rule = ACTIONS[action];
    if (!rule.roles.includes(role)) {
        return action === "accept" || action === "requestChanges"
            ? "Seul le client peut accepter la grille ou demander des changements."
            : "Seule une cheffe ou un chef de mission peut modifier la grille.";
    }
    if (status !== rule.from) {
        if (status === null) return "Aucune version de la grille n'est en cours.";
        if (status === "PROPOSED" && action === "edit") return "La grille est chez le client. Retirez la proposition pour la modifier.";
        if (status === "DRAFT") return "Cette version n'a pas encore été proposée au client.";
        return "Cette version de la grille ne peut plus changer.";
    }
    return null;
}

export function nextStatus(action: GrilleAction): GrilleStatusValue {
    return ACTIONS[action].to;
}

export type VersionDates = { version: number; status: GrilleStatusValue; acceptedAt: Date | null };

/**
 * The version that judges a call made at `at`: the last one accepted on or before that
 * moment, even if it has been superseded since. Null when no grille was accepted yet,
 * which means the call was made without a signed grille.
 */
export function versionInForce<T extends VersionDates>(versions: T[], at: Date): T | null {
    let best: T | null = null;
    for (const v of versions) {
        if (!v.acceptedAt || (v.status !== "ACCEPTED" && v.status !== "SUPERSEDED")) continue;
        if (v.acceptedAt.getTime() > at.getTime()) continue;
        if (!best || v.acceptedAt.getTime() > (best.acceptedAt as Date).getTime()) best = v;
    }
    return best;
}

export function nextVersionNumber(versions: Array<{ version: number }>): number {
    return versions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
}

/** A new draft starts from the version in force, so a change is a diff, not a blank page. */
export function draftFrom(accepted: { target: unknown; criteria: Array<{ kind: CriterionKind; label: string; guidance: string | null; position: number }> }): GrilleDraftInput {
    const sorted = [...accepted.criteria].sort((a, b) => CRITERION_KINDS.indexOf(a.kind) - CRITERION_KINDS.indexOf(b.kind) || a.position - b.position);
    return {
        target: (accepted.target ?? {}) as Partial<GrilleTarget>,
        criteria: sorted.map((c) => ({ kind: c.kind, label: c.label, guidance: c.guidance })),
        changeNote: null,
    };
}
