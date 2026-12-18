"use client";

// Read-only body of one grille version: the target, then the criteria by kind
// with how each one is checked. Shared by the chef de mission, client and SDR screens.

import { CRITERION_KINDS } from "@/lib/grille/rules";
import { KIND_LABELS, TARGET_FIELDS, type GrilleContent } from "@/lib/grille/view";
import { cn } from "@/lib/utils";

export function GrilleContentView({ content, compact = false, className }: { content: GrilleContent; compact?: boolean; className?: string }) {
    const { target } = content;
    return (
        <div className={cn("space-y-6", className)}>
            <section aria-label="Cible">
                <h4 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-3">Cible</h4>
                <dl className={cn("mt-2 grid gap-x-6 gap-y-3", compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
                    {TARGET_FIELDS.map(({ key, label }) => (
                        <div key={key} className="min-w-0">
                            <dt className="text-[13px] text-ink-3">{label}</dt>
                            <dd className="mt-1 flex flex-wrap gap-1.5">
                                {target[key].length ? (
                                    target[key].map((item) => (
                                        <span key={item} className="inline-flex min-h-6 items-center rounded-chip border border-line bg-surface-2 px-2 text-[13px] text-ink-2">
                                            {item}
                                        </span>
                                    ))
                                ) : (
                                    <span className="text-[13px] text-ink-4">Non précisé</span>
                                )}
                            </dd>
                        </div>
                    ))}
                </dl>
                {target.notes && <p className="mt-3 whitespace-pre-line text-[14px] leading-relaxed text-ink-2">{target.notes}</p>}
            </section>

            {CRITERION_KINDS.map((kind) => {
                const items = content.criteria.filter((c) => c.kind === kind);
                if (!items.length && kind !== "MANDATORY") return null;
                const labels = KIND_LABELS[kind];
                return (
                    <section key={kind} aria-label={labels.many}>
                        <h4 className="text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-3">
                            {labels.many} <span className="tabular-nums text-ink-4">({items.length})</span>
                        </h4>
                        {!compact && <p className="mt-0.5 text-[13px] text-ink-3 text-pretty">{labels.help}</p>}
                        {items.length ? (
                            <ol className="mt-2 space-y-2">
                                {items.map((c, i) => (
                                    <li key={`${c.label}-${i}`} className="flex gap-3 rounded-panel border border-line-subtle bg-surface px-3 py-2.5">
                                        <span className="mt-px w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-ink-4">{i + 1}.</span>
                                        <div className="min-w-0">
                                            <p className="text-[14px] font-medium text-ink">{c.label}</p>
                                            {c.guidance && <p className="mt-0.5 whitespace-pre-line text-[13px] leading-relaxed text-ink-3">{c.guidance}</p>}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="mt-2 text-[13px] text-ink-4">Aucun pour l&apos;instant.</p>
                        )}
                    </section>
                );
            })}
        </div>
    );
}
