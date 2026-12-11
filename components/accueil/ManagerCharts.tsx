"use client";

// Hand-built charts of the manager home, in the language of the client letter
// (components/client/letter/LetterCharts.tsx): plain bars, the accent kept for
// RDV, primary shades for the steps before, hatching for "not reached", and a
// definition on hover for every figure. Pure views: no fetching, no counting
// beyond simple ratios. Enhanced for managers: previous-period comparison,
// hover read-outs on the trend, per-SDR and per-mission breakdowns.

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/missions/pulse";
import { foldStatusCounts } from "@/lib/statuses/catalog";
import { ACTION_RESULT_LABELS } from "@/lib/types";
import { outcomeOf, prettyResult, type OutcomeKey, type OutcomeSlice } from "@/lib/manager-home/outcomes";
import type { PeriodBucket } from "@/lib/manager-home/types";
import { FOCUS_RING } from "@/components/ui/recipes";
import { DeltaChip } from "@/components/ui/board";
import { DEFINED, Definition } from "@/components/client/letter/Definition";
import { HATCH } from "@/components/client/letter/LetterCharts";

const fr = (n: number) => n.toLocaleString("fr-FR");
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

// ── Trend: RDV or actions per bucket, or cumulative RDV ───────────────────

export type TrendMode = "meetings" | "actions" | "cumulative";

export function TrendChart({ series, mode, previousMeetings, liveLast }: {
    series: PeriodBucket[];
    mode: TrendMode;
    /** Previous period's RDV total: draws the "same pace as before" marker in cumulative mode. */
    previousMeetings: number | null;
    /** The last bucket is still running (the period ends today). */
    liveLast: boolean;
}) {
    const [hover, setHover] = useState<number | null>(null);
    let running = 0;
    const points = series.map((b, i) => {
        running += b.meetings;
        const pace = previousMeetings === null ? null : (previousMeetings * (i + 1)) / series.length;
        return { ...b, cumul: running, pace };
    });
    const valueOf = (p: (typeof points)[number]) => (mode === "actions" ? p.actions : mode === "cumulative" ? p.cumul : p.meetings);
    const max = Math.max(1, ...points.map(valueOf), ...(mode === "cumulative" ? points.map((p) => p.pace ?? 0) : []));
    const dense = points.length > 16;
    const labelEvery = points.length > 24 ? 4 : dense ? 2 : 1;
    const shown = hover !== null ? points[hover] : null;
    const unitLabel = mode === "actions" ? "actions" : "RDV";

    const fill = (i: number, last: boolean) => {
        const live = last && liveLast;
        if (mode === "actions") return live ? "border border-b-0 border-primary-400 bg-primary-100" : hover === i ? "bg-primary-500" : "bg-primary-300";
        if (live) return "border border-b-0 border-accent bg-accent-soft";
        return hover === i ? "bg-accent-700" : mode === "cumulative" ? "bg-accent/80" : "bg-accent";
    };

    return (
        <div>
            {/* Read-out: the hovered bucket, or the hint. Fixed height so the chart never jumps. */}
            <p className="flex h-5 items-center gap-2 text-[13px] text-ink-3" aria-live="polite">
                {shown ? (
                    <>
                        <span className="font-semibold text-ink">{shown.label}</span>
                        <span className="tabular-nums">{fr(shown.meetings)} RDV</span>
                        <span aria-hidden>·</span>
                        <span className="tabular-nums">{fr(shown.actions)} actions</span>
                        {shown.actions > 0 && <span className="tabular-nums">· {formatPercent(shown.meetings / shown.actions)} des actions</span>}
                        {mode === "cumulative" && shown.pace !== null && (
                            <span className="tabular-nums">· cumul {fr(shown.cumul)} pour {fr(Math.round(shown.pace))} au rythme d’avant</span>
                        )}
                    </>
                ) : (
                    <span>Passez sur une barre pour le détail.</span>
                )}
            </p>
            <div
                role="img"
                aria-label={`${mode === "cumulative" ? "RDV cumulés" : unitLabel} : ${points.map((p) => `${p.label} ${valueOf(p)}`).join(", ")}`}
                className={cn("relative mt-2 flex h-48 items-end border-b border-line pt-6", dense ? "gap-[3px]" : "gap-1.5 sm:gap-2.5")}
                onMouseLeave={() => setHover(null)}
            >
                {points.map((p, i) => {
                    const v = valueOf(p);
                    const last = i === points.length - 1;
                    return (
                        <div
                            key={p.key}
                            className="relative flex h-full min-w-0 flex-1 cursor-default flex-col items-center justify-end gap-1"
                            onMouseEnter={() => setHover(i)}
                        >
                            {!dense && <span className={cn("text-xs tabular-nums", v ? "text-ink" : "text-ink-4")}>{fr(v)}</span>}
                            {dense && hover === i && (
                                <span className="absolute -top-1 z-10 rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-surface">{fr(v)}</span>
                            )}
                            <div
                                className={cn("w-full max-w-12 rounded-t-md transition-colors", fill(i, last))}
                                style={{ height: `${Math.max(v ? 6 : 2, (v / max) * 150)}px` }}
                            />
                            {mode === "cumulative" && p.pace !== null && (
                                <span
                                    className="pointer-events-none absolute inset-x-0 mx-auto h-0.5 max-w-12 rounded-full bg-ink"
                                    style={{ bottom: `${(p.pace / max) * 150}px` }}
                                    aria-hidden
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            <div className={cn("mt-1.5 flex text-[11px] text-ink-3", dense ? "gap-[3px]" : "gap-1.5 sm:gap-2.5")}>
                {points.map((p, i) => (
                    <span key={p.key} className={cn("min-w-0 flex-1 text-center", dense ? "flex justify-center overflow-visible whitespace-nowrap" : "truncate")}>
                        {i === points.length - 1 && liveLast ? "en cours" : (points.length - 1 - i) % labelEvery === 0 ? p.label : ""}
                    </span>
                ))}
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1.5">
                    <span className={cn("h-2.5 w-2.5 rounded-sm", mode === "actions" ? "bg-primary-300" : "bg-accent")} aria-hidden />
                    {mode === "actions" ? "Actions CRM" : mode === "cumulative" ? "RDV cumulés" : "RDV décrochés"}
                </span>
                {liveLast && (
                    <span className="inline-flex items-center gap-1.5">
                        <span className={cn("h-2.5 w-2.5 rounded-sm border", mode === "actions" ? "border-primary-400 bg-primary-100" : "border-accent bg-accent-soft")} aria-hidden />
                        En cours, en direct
                    </span>
                )}
                {mode === "cumulative" && previousMeetings !== null && (
                    <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded-full bg-ink" aria-hidden />Même rythme que la période précédente</span>
                )}
            </p>
        </div>
    );
}

// ── This period against the previous one ──────────────────────────────────

export interface CompareRow {
    key: string;
    label: string;
    definition: string;
    current: number;
    previous: number | null;
    /** Accent for RDV, primary for the rest. */
    accent?: boolean;
}

export function CompareChart({ rows }: { rows: CompareRow[] }) {
    return (
        <ul className="space-y-5">
            {rows.map((r) => {
                const top = Math.max(1, r.current, r.previous ?? 0);
                const delta = r.previous && r.previous > 0 ? Math.round(((r.current - r.previous) / r.previous) * 1000) / 10 : null;
                return (
                    <li key={r.key}>
                        <Definition text={r.definition} className="rounded-lg">
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-3">
                                    <span className={cn("text-sm text-ink-2", DEFINED)}>{r.label}</span>
                                    <DeltaChip value={delta} />
                                </div>
                                <div className="grid grid-cols-[minmax(0,1fr)_3.5rem] items-center gap-x-3 gap-y-1">
                                    <div className="h-3 rounded-r-md bg-surface-3" aria-hidden>
                                        <div className={cn("h-full min-w-[4px] rounded-r-md", r.accent ? "bg-accent" : "bg-primary-400")} style={{ width: `${(r.current / top) * 100}%` }} />
                                    </div>
                                    <span className="text-right text-sm font-medium tabular-nums text-ink">{fr(r.current)}</span>
                                    <div className="h-3 rounded-r-md bg-surface-3" aria-hidden>
                                        {r.previous !== null && <div className="h-full min-w-[4px] rounded-r-md" style={{ width: `${(r.previous / top) * 100}%`, ...HATCH }} />}
                                    </div>
                                    <span className="text-right text-xs tabular-nums text-ink-3">{r.previous === null ? "—" : fr(r.previous)}</span>
                                </div>
                            </div>
                        </Definition>
                    </li>
                );
            })}
        </ul>
    );
}

// ── From activity to RDV ──────────────────────────────────────────────────

export interface FunnelStep {
    key: string;
    label: string;
    count: number;
    definition: string;
    fill: string;
}

export function ManagerFunnel({ steps }: { steps: FunnelStep[] }) {
    const top = Math.max(1, ...steps.map((s) => s.count));
    return (
        <ol className="space-y-2.5">
            {steps.map((s, i) => {
                const prev = i > 0 ? steps[i - 1].count : null;
                const rate = prev !== null ? ratio(s.count, prev) : null;
                return (
                    <li key={s.key}>
                        <Definition text={s.definition} className="rounded-lg">
                            <div className="grid grid-cols-[minmax(0,1fr)_auto_3.25rem] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_4.5rem_3.25rem]">
                                <span className={cn("truncate text-sm text-ink-2", DEFINED)}>{s.label}</span>
                                <div className="order-last col-span-3 h-5 rounded-r-md bg-surface-3 sm:order-none sm:col-span-1 sm:h-6" aria-hidden>
                                    <div className={cn("h-full min-w-[4px] rounded-r-md", s.fill)} style={{ width: `${Math.min(100, (s.count / top) * 100)}%` }} />
                                </div>
                                <span className="text-right text-sm tabular-nums text-ink">{fr(s.count)}</span>
                                <span className="text-right text-xs tabular-nums text-ink-3">{rate === null ? "" : formatPercent(Math.min(rate, 9.99))}</span>
                            </div>
                        </Definition>
                    </li>
                );
            })}
        </ol>
    );
}

// ── Qualifications: what the calls ended on ──────────────────────────────

const OUTCOME_FILL: Record<OutcomeKey, { className?: string; style?: CSSProperties }> = {
    meeting: { className: "bg-accent" },
    interested: { className: "bg-primary-600" },
    callback: { className: "bg-primary-300" },
    refusal: { className: "bg-ink-3" },
    noReach: { style: HATCH },
    dataIssue: { className: "bg-line-strong" },
    other: { className: "bg-primary-100" },
};

const OUTCOME_DEFINITION: Record<OutcomeKey, string> = {
    meeting: "Actions qualifiées « RDV obtenu » sur la période.",
    interested: "Intéressé ou projet à suivre : un décideur à faire avancer.",
    callback: "Rappel demandé, rappel ou relance planifiés.",
    refusal: "Refus, refus argumenté ou catégorique, disqualifié ou hors cible.",
    noReach: "Pas de réponse, barrage standard ou secrétaire, mauvais interlocuteur, géré par le siège.",
    dataIssue: "Numéro faux ou invalide, doublon : un problème de données.",
    other: "Tout le reste : emails, notes et suivis sans résultat d’appel.",
};

export function OutcomeChart({ slices, total, breakdown }: {
    slices: OutcomeSlice[];
    total: number;
    breakdown: Record<string, number>;
}) {
    const codes = Object.entries(foldStatusCounts(breakdown)).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    return (
        <div className="space-y-4">
            <div
                role="img"
                aria-label={`Résultats des ${fr(total)} actions : ${slices.map((s) => `${s.label} ${s.count}`).join(", ")}`}
                className="flex h-9 gap-[3px] overflow-hidden rounded-lg bg-surface-3"
            >
                {slices.map((s) => (
                    <div
                        key={s.key}
                        title={`${s.label} : ${fr(s.count)}`}
                        className={cn("h-full min-w-[3px]", OUTCOME_FILL[s.key].className)}
                        style={{ flex: `${s.count} 1 0`, ...OUTCOME_FILL[s.key].style }}
                    />
                ))}
            </div>
            <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                {slices.map((s) => (
                    <li key={s.key}>
                        <details className="group">
                            <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-3 rounded-md border-t border-line-subtle py-2 text-sm [&::-webkit-details-marker]:hidden", FOCUS_RING)}>
                                <span className="flex min-w-0 items-center gap-2 text-ink-2" title={OUTCOME_DEFINITION[s.key]}>
                                    <span className={cn("h-3 w-3 shrink-0 rounded-[3px]", OUTCOME_FILL[s.key].className)} style={OUTCOME_FILL[s.key].style} aria-hidden />
                                    <span className={cn("truncate", DEFINED)}>{s.label}</span>
                                </span>
                                <span className="flex items-center gap-2 tabular-nums text-ink">
                                    {fr(s.count)}
                                    <span className="w-9 text-right text-xs text-ink-3">{total ? formatPercent(s.count / total) : ""}</span>
                                    <ChevronDown className="size-3.5 text-ink-4 group-open:rotate-180" aria-hidden />
                                </span>
                            </summary>
                            <ul className="mb-2 space-y-1 rounded-lg bg-surface-2 px-3 py-2">
                                {codes.filter(([code]) => outcomeOf(code) === s.key).map(([code, n]) => (
                                    <li key={code} className="flex justify-between gap-3 text-xs text-ink-2">
                                        <span className="min-w-0 break-words">{prettyResult(code, ACTION_RESULT_LABELS)}</span>
                                        <span className="tabular-nums">{fr(n)}</span>
                                    </li>
                                ))}
                            </ul>
                        </details>
                    </li>
                ))}
            </ul>
        </div>
    );
}

// ── The team ──────────────────────────────────────────────────────────────

export interface TeamRow {
    id: string;
    name: string;
    rdv: number;
    actions: number;
    /** Allo totals: undefined while loading, null when unknown. */
    calls?: number | null;
    connected?: number | null;
}

export function TeamChart({ rows, totalRdv, callsLoading }: { rows: TeamRow[]; totalRdv: number; callsLoading: boolean }) {
    const top = Math.max(1, ...rows.map((r) => r.rdv));
    const dash = callsLoading ? "…" : "—";
    return (
        <ol className="space-y-4">
            {rows.map((r, i) => {
                const conv = r.connected ? ratio(r.rdv, r.connected) : null;
                return (
                    <li key={r.id} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-baseline gap-2">
                                <span className={cn("w-4 shrink-0 text-right text-xs tabular-nums", i === 0 ? "font-semibold text-accent-700" : "text-ink-3")}>{i + 1}</span>
                                <span className="truncate font-medium text-ink">{r.name}</span>
                            </span>
                            <span className="shrink-0 tabular-nums text-ink">
                                {fr(r.rdv)} RDV
                                <span className="ml-2 text-xs text-ink-3">{totalRdv ? formatPercent(r.rdv / totalRdv) : ""}</span>
                            </span>
                        </div>
                        <div className="ml-6 h-2 rounded-full bg-surface-3" aria-hidden>
                            <div className={cn("h-full min-w-[4px] rounded-full", i === 0 ? "bg-accent" : "bg-primary-400")} style={{ width: `${(r.rdv / top) * 100}%` }} />
                        </div>
                        <p className="ml-6 flex flex-wrap gap-x-3 text-xs tabular-nums text-ink-3">
                            <span>{r.calls != null ? fr(r.calls) : dash} appels</span>
                            <span>{r.connected != null ? fr(r.connected) : dash} joints</span>
                            <span>{fr(r.actions)} actions</span>
                            {conv !== null && <span className="text-ink-2">{formatPercent(conv)} des joints en RDV</span>}
                        </p>
                    </li>
                );
            })}
        </ol>
    );
}

// ── Missions ──────────────────────────────────────────────────────────────

export interface MissionRow {
    id: string;
    name: string;
    clientId: string;
    clientName: string;
    meetings: number;
    actions: number;
    sdrCount: number;
}

export function MissionChart({ rows, totalRdv }: { rows: MissionRow[]; totalRdv: number }) {
    const top = Math.max(1, ...rows.map((r) => r.meetings));
    return (
        <ul className="-mx-2 space-y-0.5">
            {rows.map((m) => {
                const perRdv = m.meetings > 0 ? Math.round(m.actions / m.meetings) : null;
                return (
                    <li key={m.id}>
                        <Link
                            href={`/manager/clients?client=${m.clientId}&mission=${m.id}`}
                            className={cn("group block rounded-[10px] px-2 py-2 transition-colors hover:bg-surface-2", FOCUS_RING)}
                        >
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="min-w-0 truncate">
                                    <span className="font-medium text-ink">{m.name}</span>
                                    <span className="ml-2 text-xs text-ink-3">{m.clientName}</span>
                                </span>
                                <span className="flex shrink-0 items-center gap-2 tabular-nums text-ink">
                                    {fr(m.meetings)} RDV
                                    <span className="w-9 text-right text-xs text-ink-3">{totalRdv ? formatPercent(m.meetings / totalRdv) : ""}</span>
                                    <ChevronRight className="size-3.5 text-ink-4 group-hover:text-ink-2" aria-hidden />
                                </span>
                            </div>
                            <div className="mt-1.5 h-2 rounded-r-md bg-surface-3" aria-hidden>
                                <div className="h-full min-w-[4px] rounded-r-md bg-accent" style={{ width: `${(m.meetings / top) * 100}%` }} />
                            </div>
                            <p className="mt-1 flex flex-wrap gap-x-3 text-xs tabular-nums text-ink-3">
                                <span>{fr(m.actions)} actions</span>
                                {perRdv !== null && <span>{fr(perRdv)} actions par RDV</span>}
                                <span>{m.sdrCount} SDR</span>
                            </p>
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}

// ── Small parts ───────────────────────────────────────────────────────────

/** Tiny bars under a figure: the shape of the period, no axis. */
export function Spark({ values, accent }: { values: number[]; accent?: boolean }) {
    if (values.length < 2) return null;
    const max = Math.max(1, ...values);
    return (
        <div className="flex h-8 items-end gap-[2px]" aria-hidden>
            {values.map((v, i) => (
                <span
                    key={i}
                    className={cn("min-w-0 flex-1 rounded-t-[2px]", accent ? "bg-accent/70" : "bg-primary-300", i === values.length - 1 && "opacity-60")}
                    style={{ height: `${Math.max(v ? 12 : 4, (v / max) * 100)}%` }}
                />
            ))}
        </div>
    );
}

export function CardHead({ id, title, sub, right }: { id: string; title: string; sub: string; right?: ReactNode }) {
    return (
        <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
                <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
                <p className="mt-0.5 text-[13px] text-ink-3">{sub}</p>
            </div>
            {right && <div className="shrink-0">{right}</div>}
        </div>
    );
}

export function Empty({ children }: { children: ReactNode }) {
    return <p className="rounded-[10px] bg-surface-2 px-4 py-6 text-center text-[13px] text-ink-3">{children}</p>;
}
