// ============================================
// GRILLE DIFF (pure, browser-safe) — what changed between two versions, in words
// the client can read before accepting.
//
// Criteria are matched by label (case and spacing ignored). A criterion whose
// label is rewritten reads as one removed and one added: the label is what the
// meeting is judged on, so a new wording is a new criterion.
// ============================================

import { CRITERION_KINDS, type CriterionKind } from "./rules";
import { KIND_LABELS, TARGET_FIELDS, type GrilleContent, type GrilleContentCriterion, type TargetListKey } from "./view";

export type ListDiff = { added: string[]; removed: string[] };

export type GrilleDiff = {
    target: Record<TargetListKey, ListDiff>;
    notesChanged: boolean;
    added: GrilleContentCriterion[];
    removed: GrilleContentCriterion[];
    /** Same label, another kind (e.g. souhaité → obligatoire). */
    moved: Array<{ label: string; from: CriterionKind; to: CriterionKind }>;
    /** Same label and kind, new « how to check it ». */
    guidanceChanged: Array<{ kind: CriterionKind; label: string; before: string | null; after: string | null }>;
    /** Kinds whose criteria kept in both versions are in another order. */
    reordered: CriterionKind[];
};

export type DiffLine = { tone: "added" | "removed" | "changed"; text: string };

const EMPTY: GrilleContent = { target: { sectors: [], companySizes: [], zones: [], functions: [] }, criteria: [] };

function key(s: string): string {
    return s.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

function diffList(before: string[], after: string[]): ListDiff {
    const b = new Set(before.map(key));
    const a = new Set(after.map(key));
    return { added: after.filter((s) => !b.has(key(s))), removed: before.filter((s) => !a.has(key(s))) };
}

function cleanGuidance(g: string | null | undefined): string | null {
    const t = (g ?? "").trim();
    return t ? t : null;
}

/** What changed from `before` (null: nothing accepted yet) to `after`. */
export function diffGrilles(before: GrilleContent | null, after: GrilleContent): GrilleDiff {
    const prev = before ?? EMPTY;
    const target = Object.fromEntries(
        TARGET_FIELDS.map(({ key: k }) => [k, diffList(prev.target[k] ?? [], after.target[k] ?? [])]),
    ) as Record<TargetListKey, ListDiff>;
    const notesChanged = (prev.target.notes ?? "").trim() !== (after.target.notes ?? "").trim();

    const prevByLabel = new Map(prev.criteria.map((c) => [key(c.label), c]));
    const nextByLabel = new Map(after.criteria.map((c) => [key(c.label), c]));

    const added: GrilleContentCriterion[] = [];
    const moved: GrilleDiff["moved"] = [];
    const guidanceChanged: GrilleDiff["guidanceChanged"] = [];
    for (const c of after.criteria) {
        const old = prevByLabel.get(key(c.label));
        if (!old) {
            added.push(c);
            continue;
        }
        if (old.kind !== c.kind) moved.push({ label: c.label, from: old.kind, to: c.kind });
        else if (cleanGuidance(old.guidance) !== cleanGuidance(c.guidance)) {
            guidanceChanged.push({ kind: c.kind, label: c.label, before: cleanGuidance(old.guidance), after: cleanGuidance(c.guidance) });
        }
    }
    const removed = prev.criteria.filter((c) => !nextByLabel.has(key(c.label)));

    const reordered: CriterionKind[] = [];
    for (const kind of CRITERION_KINDS) {
        const kept = (list: GrilleContentCriterion[], other: Map<string, GrilleContentCriterion>) =>
            list.filter((c) => c.kind === kind && other.get(key(c.label))?.kind === kind).map((c) => key(c.label));
        const was = kept(prev.criteria, nextByLabel);
        const now = kept(after.criteria, prevByLabel);
        if (was.join("\n") !== now.join("\n")) reordered.push(kind);
    }

    return { target, notesChanged, added, removed, moved, guidanceChanged, reordered };
}

export function isEmptyDiff(d: GrilleDiff): boolean {
    return (
        Object.values(d.target).every((l) => !l.added.length && !l.removed.length) &&
        !d.notesChanged &&
        !d.added.length &&
        !d.removed.length &&
        !d.moved.length &&
        !d.guidanceChanged.length &&
        !d.reordered.length
    );
}

const quote = (s: string) => `« ${s} »`;
const quoted = (items: string[]) => items.map(quote).join(", ");

/** The diff as short French sentences, target first, then criteria by kind. */
export function describeDiff(d: GrilleDiff): DiffLine[] {
    const lines: DiffLine[] = [];
    for (const { key: k, label } of TARGET_FIELDS) {
        const { added, removed } = d.target[k];
        if (added.length) lines.push({ tone: "added", text: `${label} : ajout de ${quoted(added)}.` });
        if (removed.length) lines.push({ tone: "removed", text: `${label} : retrait de ${quoted(removed)}.` });
    }
    if (d.notesChanged) lines.push({ tone: "changed", text: "Les précisions sur la cible ont changé." });

    for (const kind of CRITERION_KINDS) {
        const one = KIND_LABELS[kind].one;
        for (const c of d.added.filter((x) => x.kind === kind)) {
            lines.push({ tone: "added", text: `${capitalize(one)} ajouté : ${quote(c.label)}.` });
        }
        for (const c of d.removed.filter((x) => x.kind === kind)) {
            lines.push({ tone: "removed", text: `${capitalize(one)} retiré : ${quote(c.label)}.` });
        }
        for (const m of d.moved.filter((x) => x.to === kind)) {
            lines.push({ tone: "changed", text: `${quote(m.label)} passe de ${KIND_LABELS[m.from].one} à ${one}.` });
        }
        for (const g of d.guidanceChanged.filter((x) => x.kind === kind)) {
            lines.push({
                tone: "changed",
                text: g.after
                    ? `${quote(g.label)} : la façon de le vérifier a changé.`
                    : `${quote(g.label)} : la précision sur la façon de le vérifier est retirée.`,
            });
        }
        if (d.reordered.includes(kind)) lines.push({ tone: "changed", text: `L'ordre des ${KIND_LABELS[kind].many.toLocaleLowerCase("fr")} a changé.` });
    }
    return lines;
}

function capitalize(s: string): string {
    return s.charAt(0).toLocaleUpperCase("fr") + s.slice(1);
}
