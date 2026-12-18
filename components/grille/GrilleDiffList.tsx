"use client";

// What changed from one version to the next, as short sentences (lib/grille/diff).

import { Minus, PenLine, Plus } from "@/components/icons";
import { describeDiff, diffGrilles, isEmptyDiff } from "@/lib/grille/diff";
import type { GrilleContent } from "@/lib/grille/view";
import { cn } from "@/lib/utils";

const TONE = {
    added: { icon: Plus, className: "text-success", label: "Ajout" },
    removed: { icon: Minus, className: "text-danger", label: "Retrait" },
    changed: { icon: PenLine, className: "text-ink-3", label: "Modification" },
} as const;

export function GrilleDiffList({
    before,
    after,
    beforeLabel,
    className,
}: {
    /** Null: nothing to compare with (first version). */
    before: GrilleContent | null;
    after: GrilleContent;
    /** « la version 2 », for the sentence above the list. */
    beforeLabel?: string;
    className?: string;
}) {
    if (!before) {
        return <p className={cn("text-[14px] text-ink-3", className)}>Première version de la grille : rien à comparer.</p>;
    }
    const diff = diffGrilles(before, after);
    if (isEmptyDiff(diff)) {
        return <p className={cn("text-[14px] text-ink-3", className)}>Aucun changement par rapport à {beforeLabel ?? "la version précédente"}.</p>;
    }
    return (
        <div className={className}>
            {beforeLabel && <p className="text-[13px] text-ink-3">Par rapport à {beforeLabel} :</p>}
            <ul className="mt-1.5 space-y-1.5">
                {describeDiff(diff).map((line, i) => {
                    const tone = TONE[line.tone];
                    const Icon = tone.icon;
                    return (
                        <li key={i} className="flex items-start gap-2 text-[14px] leading-snug text-ink-2">
                            <Icon className={cn("mt-0.5 size-4 shrink-0", tone.className)} aria-label={tone.label} />
                            <span className="min-w-0">{line.text}</span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
