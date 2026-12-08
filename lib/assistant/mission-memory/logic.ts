/**
 * Versioned memory of a client's mission: five cards, each with its versions,
 * and one change log. Pure and importable from the browser.
 *     npx tsx --test lib/assistant/mission-memory/logic.test.ts
 *
 * Days travel as "yyyy-MM-dd" (a change applies from a day, not from a minute),
 * so comparing two days is comparing two strings.
 */

export const MEMORY_SECTION_IDS = ["objectifs", "ciblage", "discours", "criteres", "resultats"] as const;
export type MemorySectionId = (typeof MEMORY_SECTION_IDS)[number];

export interface MemorySection {
    id: MemorySectionId;
    label: string;
    /** What the card holds, shown while it is empty. */
    hint: string;
    /** Name of a change of this card in the log and in the form. */
    change: string;
    placeholder: string;
}

export const MEMORY_SECTIONS: readonly MemorySection[] = [
    {
        id: "objectifs",
        label: "Objectifs & KPIs",
        hint: "RDV attendus, rythme d’appels, échéance.",
        change: "Évolution des objectifs",
        placeholder: "Ex. : 12 RDV qualifiés par mois\n80 appels par jour et par SDR",
    },
    {
        id: "ciblage",
        label: "Ciblage & ICP",
        hint: "Secteurs, tailles, zones et fonctions visés.",
        change: "Changement de cible",
        placeholder: "Ex. : PME industrielles de 50 à 250 salariés\nDAF et directeurs d’usine, Auvergne-Rhône-Alpes",
    },
    {
        id: "discours",
        label: "Discours & argumentaire",
        hint: "Accroche, promesse et réponses aux objections.",
        change: "Mise à jour du discours",
        placeholder: "Ex. : Accroche sur la baisse des coûts d’énergie\nNe plus parler du prix au premier appel",
    },
    {
        id: "criteres",
        label: "Critères de validation d’un RDV",
        hint: "Ce qui rend un RDV valable pour le client.",
        change: "Nouveaux critères de validation",
        placeholder: "Ex. : Décideur présent\nProjet dans les 6 mois",
    },
    {
        id: "resultats",
        label: "Résultats & performance",
        hint: "Bilans intermédiaires et enseignements.",
        change: "Bilan intermédiaire",
        placeholder: "Ex. : 9 RDV en novembre, 7 tenus\nLes ETI répondent mieux que les PME",
    },
];

export const CHANGE_CONTENT_MAX = 4000;
export const CHANGE_NOTE_MAX = 600;

export function memorySection(id: MemorySectionId): MemorySection {
    return MEMORY_SECTIONS.find((s) => s.id === id) ?? MEMORY_SECTIONS[0];
}

export function isMemorySection(value: unknown): value is MemorySectionId {
    return (MEMORY_SECTION_IDS as readonly unknown[]).includes(value);
}

/** One version, as the API returns it. */
export interface MemoryChange {
    id: string;
    section: MemorySectionId;
    version: number;
    content: string;
    note: string | null;
    /** "yyyy-MM-dd" */
    effectiveOn: string;
    createdAt: string;
    authorName: string | null;
}

// ============================================
// Days
// ============================================

/** Today in Paris, "yyyy-MM-dd". */
export function parisToday(now: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function isDay(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** « 12 nov. 2026 » */
export function dayLabel(day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string {
    return new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

// ============================================
// Versions
// ============================================

export interface SectionState {
    section: MemorySection;
    /** Newest first. */
    versions: MemoryChange[];
    /** The version that applies today. */
    current: MemoryChange | null;
    /** The next version to come, when one is planned. */
    planned: MemoryChange | null;
    /** The highest version, planned or not: the next one starts from it. */
    latest: MemoryChange | null;
}

export function sectionStates(changes: readonly MemoryChange[], today: string): SectionState[] {
    return MEMORY_SECTIONS.map((section) => {
        const versions = changes.filter((c) => c.section === section.id).sort((a, b) => b.version - a.version);
        const toCome = versions.filter((v) => v.effectiveOn > today);
        return {
            section,
            versions,
            current: versions.find((v) => v.effectiveOn <= today) ?? null,
            planned: toCome[toCome.length - 1] ?? null,
            latest: versions[0] ?? null,
        };
    });
}

/** The log: latest day first, then the latest entry of the day. */
export function changeLog(changes: readonly MemoryChange[], section: MemorySectionId | null = null): MemoryChange[] {
    return changes
        .filter((c) => !section || c.section === section)
        .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn) || b.createdAt.localeCompare(a.createdAt) || b.version - a.version);
}

export function previousVersion(changes: readonly MemoryChange[], change: MemoryChange): MemoryChange | null {
    return changes.find((c) => c.section === change.section && c.version === change.version - 1) ?? null;
}

const linesOf = (text: string): string[] =>
    text
        .split("\n")
        .map((l) => l.trim().replace(/^[-•*]\s+/, ""))
        .filter(Boolean);

/** Lines that left and lines that came in, in reading order. */
export function changedLines(before: string, after: string): { removed: string[]; added: string[] } {
    const a = linesOf(before);
    const b = linesOf(after);
    return { removed: a.filter((l) => !b.includes(l)), added: b.filter((l) => !a.includes(l)) };
}

// ============================================
// Writing a version
// ============================================

export interface ChangeDraft {
    section: MemorySectionId;
    content: string;
    note: string;
    effectiveOn: string;
}

export type ChangeErrors = Partial<Record<"content" | "note" | "effectiveOn", string>>;

/** What stops a draft from being saved, field by field. The server applies the same rules. */
export function checkChange(draft: ChangeDraft, latest: Pick<MemoryChange, "content" | "effectiveOn" | "version"> | null): ChangeErrors {
    const errors: ChangeErrors = {};
    const content = draft.content.trim();
    if (!content) errors.content = "Écris ce que la mémoire doit retenir.";
    else if (content.length > CHANGE_CONTENT_MAX) errors.content = `Raccourcis le texte à ${CHANGE_CONTENT_MAX.toLocaleString("fr-FR")} caractères.`;
    else if (latest && content === latest.content.trim()) errors.content = `Modifie le texte : il est identique à la v${latest.version}.`;
    if (draft.note.trim().length > CHANGE_NOTE_MAX) errors.note = `Raccourcis la raison à ${CHANGE_NOTE_MAX} caractères.`;
    if (!isDay(draft.effectiveOn)) errors.effectiveOn = "Choisis une date d’effet.";
    else if (latest && draft.effectiveOn < latest.effectiveOn)
        errors.effectiveOn = `Choisis le ${dayLabel(latest.effectiveOn)} ou après : la v${latest.version} commence ce jour-là.`;
    return errors;
}

// ============================================
// What the model reads
// ============================================

/**
 * The versions that apply today, then the changes to come. Empty when nothing
 * is written. Contents are data typed by managers, one card under each title.
 */
export function renderMissionMemory(changes: readonly MemoryChange[], today: string): string {
    const states = sectionStates(changes, today);
    const parts: string[] = [];
    for (const { section, current, planned } of states) {
        const lines: string[] = [];
        if (current) lines.push(`### ${section.label} (v${current.version}, depuis le ${dayLabel(current.effectiveOn)})`, current.content.trim());
        if (planned) {
            if (!current) lines.push(`### ${section.label}`);
            lines.push(`À partir du ${dayLabel(planned.effectiveOn)} (v${planned.version}) : ${planned.content.trim()}`);
        }
        if (lines.length) parts.push(lines.join("\n"));
    }
    if (parts.length === 0) return "";
    return [
        "## Mémoire de la mission (tenue par les managers, à jour : elle prime sur les échanges et documents plus anciens)",
        ...parts,
    ].join("\n\n");
}
