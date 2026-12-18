"use client";

// Every accepted version, newest first: who accepted it and when, until when it
// was in force, and what it changed from the one before.

import { useState } from "react";
import { ChevronDown, History } from "@/components/icons";
import { Badge } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { contentOf, formatDay, formatMoment, STATUS_LABELS } from "@/lib/grille/view";
import { cn } from "@/lib/utils";
import type { GrilleView } from "./api";
import { GrilleContentView } from "./GrilleContentView";
import { GrilleDiffList } from "./GrilleDiffList";

export function acceptedLine(v: GrilleView): string {
    const when = formatMoment(v.acceptedAt);
    const who = v.acceptedByName ? ` par ${v.acceptedByName}` : "";
    return when ? `Acceptée le ${when}${who}` : "Acceptée";
}

export function GrilleHistory({ versions, className }: { versions: GrilleView[]; className?: string }) {
    const sorted = [...versions].sort((a, b) => b.version - a.version);
    const [openId, setOpenId] = useState<string | null>(null);
    if (!sorted.length) return null;
    return (
        <section className={cn("rounded-card border border-transparent bg-surface shadow-edge", className)} aria-labelledby="grille-history-title">
            <header className="flex items-center gap-2 border-b border-line-subtle px-6 py-4">
                <History className="size-4 text-ink-3" aria-hidden />
                <h3 id="grille-history-title" className="text-[15px] font-semibold text-ink">
                    Historique des versions
                </h3>
            </header>
            <ul className="divide-y divide-line-subtle">
                {sorted.map((v, i) => {
                    const previous = sorted[i + 1] ?? null;
                    const expanded = openId === v.id;
                    const panelId = `grille-version-${v.id}`;
                    return (
                        <li key={v.id}>
                            <button
                                type="button"
                                onClick={() => setOpenId(expanded ? null : v.id)}
                                aria-expanded={expanded}
                                aria-controls={panelId}
                                className={cn("flex w-full items-center gap-3 px-6 py-3.5 text-left transition-colors hover:bg-surface-2", FOCUS_RING)}
                            >
                                <span className="text-[14px] font-semibold tabular-nums text-ink">Version {v.version}</span>
                                <Badge variant={v.status === "ACCEPTED" ? "success" : "default"} size="sm">
                                    {STATUS_LABELS[v.status]}
                                </Badge>
                                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-3">
                                    {acceptedLine(v)}
                                    {v.supersededAt ? ` · remplacée le ${formatDay(v.supersededAt)}` : ""}
                                </span>
                                <ChevronDown className={cn("size-4 shrink-0 text-ink-3 transition-transform", expanded && "rotate-180")} aria-hidden />
                            </button>
                            {expanded && (
                                <div id={panelId} className="space-y-5 bg-surface-2/40 px-6 pb-6 pt-2">
                                    {v.changeNote && (
                                        <div>
                                            <p className="text-[13px] font-semibold text-ink-2">Note de la cheffe ou du chef de mission</p>
                                            <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{v.changeNote}</p>
                                        </div>
                                    )}
                                    {v.changesRequestedComment && (
                                        <div>
                                            <p className="text-[13px] font-semibold text-ink-2">
                                                Changements demandés par le client{v.changesRequestedAt ? `, le ${formatDay(v.changesRequestedAt)}` : ""}
                                            </p>
                                            <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{v.changesRequestedComment}</p>
                                        </div>
                                    )}
                                    <div>
                                        <p className="text-[13px] font-semibold text-ink-2">Ce qui a changé</p>
                                        <GrilleDiffList
                                            className="mt-1"
                                            before={previous ? contentOf(previous) : null}
                                            after={contentOf(v)}
                                            beforeLabel={previous ? `la version ${previous.version}` : undefined}
                                        />
                                    </div>
                                    <GrilleContentView content={contentOf(v)} />
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
