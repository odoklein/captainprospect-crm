// ============================================
// GRILLE VIEW HELPERS (pure, browser-safe) — labels and readers shared by the
// chef de mission, client and SDR screens (components/grille).
// No database and no server import: client components import this file.
// ============================================

import { CRITERION_KINDS, type CriterionKind, type GrilleStatusValue, type GrilleTarget } from "./rules";

export type TargetListKey = "sectors" | "companySizes" | "zones" | "functions";

export const TARGET_FIELDS: ReadonlyArray<{ key: TargetListKey; label: string; placeholder: string }> = [
    { key: "sectors", label: "Secteurs", placeholder: "Ex. Logiciel, industrie…" },
    { key: "companySizes", label: "Tailles d'entreprise", placeholder: "Ex. 50 à 250 salariés" },
    { key: "zones", label: "Zones", placeholder: "Ex. Île-de-France" },
    { key: "functions", label: "Fonctions", placeholder: "Ex. Directeur commercial" },
];

export const KIND_LABELS: Record<CriterionKind, { many: string; one: string; add: string; guidance: string; help: string }> = {
    MANDATORY: {
        many: "Critères obligatoires",
        one: "critère obligatoire",
        add: "Ajouter un critère obligatoire",
        guidance: "Comment le vérifier à l'écoute",
        help: "Vérifiés à l'écoute de l'appel. Un seul manque et le RDV est hors cible.",
    },
    WISHED: {
        many: "Critères souhaités",
        one: "critère souhaité",
        add: "Ajouter un critère souhaité",
        guidance: "Précision",
        help: "Ils enrichissent la fiche du RDV et ne décident jamais de sa validation.",
    },
    EXCLUSION: {
        many: "Motifs d'exclusion",
        one: "motif d'exclusion",
        add: "Ajouter un motif d'exclusion",
        guidance: "Précision",
        help: "Les entreprises ou situations à ne pas solliciter.",
    },
};

export const STATUS_LABELS: Record<GrilleStatusValue, string> = {
    DRAFT: "Brouillon",
    PROPOSED: "Proposée au client",
    ACCEPTED: "En vigueur",
    SUPERSEDED: "Remplacée",
};

export type GrilleContentCriterion = { kind: CriterionKind; label: string; guidance: string | null };
export type GrilleContent = { target: GrilleTarget; criteria: GrilleContentCriterion[] };

function strings(v: unknown): string[] {
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "") : [];
}

/** The target JSON of a version as stored, read defensively (older rows may lack a list). */
export function readTarget(raw: unknown): GrilleTarget {
    const t = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const notes = typeof t.notes === "string" && t.notes.trim() ? t.notes : undefined;
    return {
        sectors: strings(t.sectors),
        companySizes: strings(t.companySizes),
        zones: strings(t.zones),
        functions: strings(t.functions),
        ...(notes ? { notes } : {}),
    };
}

/** Content of a version, criteria ordered by kind then position. */
export function contentOf(v: {
    target: unknown;
    criteria: Array<{ kind: CriterionKind; label: string; guidance: string | null; position?: number }>;
}): GrilleContent {
    const criteria = [...v.criteria]
        .map((c, i) => ({ c, i }))
        .sort((a, b) => CRITERION_KINDS.indexOf(a.c.kind) - CRITERION_KINDS.indexOf(b.c.kind) || (a.c.position ?? a.i) - (b.c.position ?? b.i))
        .map(({ c }) => ({ kind: c.kind, label: c.label, guidance: c.guidance ?? null }));
    return { target: readTarget(v.target), criteria };
}

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
const DATE_TIME = new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
});

/** « 14 décembre 2026 », or "" when there is no date. */
export function formatDay(iso: string | null | undefined): string {
    return iso ? DATE.format(new Date(iso)) : "";
}

/** « 14 décembre 2026 à 10:32 », or "". */
export function formatMoment(iso: string | null | undefined): string {
    return iso ? DATE_TIME.format(new Date(iso)) : "";
}
