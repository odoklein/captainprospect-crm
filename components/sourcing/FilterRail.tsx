"use client";

import { useState } from "react";
import { Check, Search } from "@/components/icons";
import { Switch } from "@/components/ui";
import { EYEBROW, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { DEPT_NAME } from "@/lib/sourcing/france";
import { SIGNALS } from "@/lib/sourcing/intel";
import type { FitGrade } from "@/lib/sourcing/types";
import type { CrmFilter, Reach, ResultFilters } from "./useResultFilters";

// ============================================
// Filter column of the workspace. Every facet shows its count on all
// results; a facet with nothing to filter is hidden.
// ============================================

const FIT_LABEL: Record<FitGrade, string> = { A: "A, à appeler en premier", B: "B, à creuser", C: "C, hors cible" };
const REACH_LABEL: Record<Reach, string> = {
    phone: "Un numéro",
    mobile: "Un mobile",
    person: "Un décideur nommé",
    email: "Un email de décideur",
    website: "Un site web",
};

export function FilterRail({ f }: { f: ResultFilters }) {
    const c = f.counts;
    const [allDepts, setAllDepts] = useState(false);
    const depts = allDepts ? c.depts : c.depts.slice(0, 8);

    return (
        <div className="space-y-6">
            <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-4" aria-hidden />
                <input
                    type="search"
                    value={f.filters.text}
                    onChange={(e) => f.set({ text: e.target.value })}
                    placeholder="Nom, ville, site"
                    aria-label="Chercher dans les résultats"
                    className="h-10 w-full rounded-control border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-4 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12"
                />
            </div>

            <Group title="Statut">
                {(
                    [
                        ["all", "Toutes", c.total],
                        ["new", "Nouvelles pour le CRM", c.total - c.known],
                        ["known", "Déjà au CRM", c.known],
                    ] as [CrmFilter, string, number][]
                ).map(([v, label, n]) => (
                    <Option key={v} on={f.filters.crm === v} radio onClick={() => f.set({ crm: v })} label={label} count={n} />
                ))}
                {c.closed > 0 && (
                    <div className="pt-1">
                        <Switch size="sm" checked={f.filters.hideClosed} onChange={(v) => f.set({ hideClosed: v })} label={`Masquer les fermées (${c.closed})`} />
                    </div>
                )}
            </Group>

            {c.scored > 0 && (
                <Group title="Fit IA">
                    {(["A", "B", "C"] as FitGrade[]).map((g) => (
                        <Option key={g} on={f.filters.fit.includes(g)} onClick={() => f.toggleFit(g)} label={FIT_LABEL[g]} count={c.fit[g]} />
                    ))}
                </Group>
            )}

            <Group title="Joignable avec">
                {(Object.keys(REACH_LABEL) as Reach[])
                    .filter((r) => c.reach[r] > 0)
                    .map((r) => (
                        <Option key={r} on={f.filters.reach.includes(r)} onClick={() => f.toggleReach(r)} label={REACH_LABEL[r]} count={c.reach[r]} />
                    ))}
            </Group>

            {SIGNALS.some((s) => c.signals[s.id]) && (
                <Group title="Signaux">
                    {SIGNALS.filter((s) => c.signals[s.id]).map((s) => (
                        <Option key={s.id} on={f.filters.signals.includes(s.id)} onClick={() => f.toggleSignal(s.id)} label={s.label} count={c.signals[s.id] ?? 0} />
                    ))}
                </Group>
            )}

            {c.sizes.length > 1 && (
                <Group title="Effectif">
                    {c.sizes.map(([size, n]) => (
                        <Option key={size} on={f.filters.sizes.includes(size)} onClick={() => f.toggleSize(size)} label={size === "Inconnu" ? "Inconnu" : `${size} salariés`} count={n} />
                    ))}
                </Group>
            )}

            {c.depts.length > 1 && (
                <Group title="Département">
                    {depts.map(([code, n]) => (
                        <Option key={code} on={f.filters.depts.includes(code)} onClick={() => f.toggleDept(code)} label={`${DEPT_NAME[code] ?? code} (${code})`} count={n} />
                    ))}
                    {c.depts.length > 8 && (
                        <button type="button" onClick={() => setAllDepts((v) => !v)} className={cn("px-2 py-1 text-xs font-semibold text-primary-700 hover:underline", FOCUS_RING)}>
                            {allDepts ? "Moins" : `Les ${c.depts.length} départements`}
                        </button>
                    )}
                </Group>
            )}

            {c.rated > 0 && (
                <Group title="Note Google">
                    <div className="flex flex-wrap gap-1.5">
                        {[0, 4, 4.5].map((r) => (
                            <button
                                key={r}
                                type="button"
                                aria-pressed={f.filters.minRating === r}
                                onClick={() => f.set({ minRating: r })}
                                className={cn(
                                    "h-8 rounded-full px-3 text-xs font-semibold transition-colors",
                                    f.filters.minRating === r ? "bg-primary-50 text-primary-700" : "bg-surface-2 text-ink-3 hover:bg-surface-3",
                                    FOCUS_RING,
                                )}
                            >
                                {r === 0 ? "Toutes" : `${String(r).replace(".", ",")} et plus`}
                            </button>
                        ))}
                    </div>
                </Group>
            )}

            {f.active && (
                <button type="button" onClick={f.clear} className={cn("w-full rounded-control bg-surface-2 py-2 text-xs font-semibold text-ink-2 hover:bg-surface-3", FOCUS_RING)}>
                    Effacer les filtres
                </button>
            )}
        </div>
    );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section>
            <h3 className={cn(EYEBROW, "mb-2 px-2")}>{title}</h3>
            <div className="space-y-0.5">{children}</div>
        </section>
    );
}

function Option({ on, onClick, label, count, radio }: { on: boolean; onClick: () => void; label: string; count: number; radio?: boolean }) {
    return (
        <button
            type="button"
            role={radio ? "radio" : "checkbox"}
            aria-checked={on}
            onClick={onClick}
            className={cn(
                "flex w-full items-center gap-2.5 rounded-control px-2 py-1.5 text-left text-sm transition-colors",
                on ? "bg-primary-50 text-primary-800" : "text-ink-2 hover:bg-surface-2",
                FOCUS_RING,
            )}
        >
            <span
                className={cn(
                    "inline-flex size-4 shrink-0 items-center justify-center",
                    radio ? "rounded-full" : "rounded-[5px]",
                    on ? "bg-primary text-primary-fg" : "bg-surface-3",
                )}
                aria-hidden
            >
                {on && (radio ? <span className="size-1.5 rounded-full bg-primary-fg" /> : <Check className="size-3" strokeWidth={3} />)}
            </span>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <span className="shrink-0 text-xs text-ink-4 tabular-nums">{count.toLocaleString("fr-FR")}</span>
        </button>
    );
}
