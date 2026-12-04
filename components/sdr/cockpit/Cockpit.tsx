"use client";

// ============================================
// SDR COCKPIT — the calling screen as one surface:
//   MissionCard — head of the queue: mission, today's goal ring, brief, tasks.
//   QueueList   — the prospects to call, one 64 px row each, one hint per row.
//   EmptyStage  — the centre when no prospect is open: who is next, one button.
// The prospect pane itself (UnifiedActionDrawer, docked) fills the centre once
// a row is open; see app/sdr/action/page.tsx.
// ============================================

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Play } from "lucide-react";
import { Kbd } from "@/components/ui";
import { cn } from "@/lib/utils";

export type HintTone = "danger" | "warning" | "success" | "neutral";
export type RowHint = { text: string; tone: HintTone };

const TONE_TEXT: Record<HintTone, string> = {
    danger: "text-danger-ink",
    warning: "text-warning-ink",
    success: "text-success-ink",
    neutral: "text-ink-3",
};
const TONE_DOT: Record<HintTone, string> = {
    danger: "bg-danger",
    warning: "bg-warning",
    success: "bg-success",
    neutral: "bg-ink-4",
};

export function initialsOf(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

// ── Mission card ─────────────────────────────────────────────────────────────

function GoalRing({ done, goal }: { done: number; goal: number }) {
    const r = 17;
    const c = 2 * Math.PI * r;
    const pct = goal > 0 ? Math.min(done / goal, 1) : 0;
    return (
        <svg width="44" height="44" viewBox="0 0 44 44" className="shrink-0 -rotate-90" aria-hidden>
            <circle cx="22" cy="22" r={r} fill="none" strokeWidth="5" className="stroke-surface-3" />
            <circle
                cx="22"
                cy="22"
                r={r}
                fill="none"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={c}
                strokeDashoffset={c * (1 - pct)}
                className={cn("transition-[stroke-dashoffset] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none", pct >= 1 ? "stroke-success" : "stroke-primary")}
            />
        </svg>
    );
}

export function MissionCard({
    picker,
    done,
    goal,
    paceLine,
    paceTone = "neutral",
    actions,
}: {
    /** The mission select. */
    picker: ReactNode;
    done: number;
    /** Today's call goal; 0 = none known. */
    goal: number;
    /** « 4 appels d'avance », « En retard de 6 »… with its tone. */
    paceLine?: string | null;
    paceTone?: HintTone;
    /** Brief and tasks buttons. */
    actions: ReactNode;
}) {
    return (
        <section aria-label="Mission et objectif du jour" className="rounded-card border border-transparent bg-surface p-3 shadow-edge">
            {/* 12 px inset around 12 px controls: 24 px card radius. */}
            {picker}
            <div className="mt-3 flex items-center gap-3 px-1">
                {goal > 0 && <GoalRing done={done} goal={goal} />}
                <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-ink tabular-nums">
                        {done}
                        {goal > 0 && <span className="font-medium text-ink-3"> sur {goal}</span>}
                        <span className="font-medium text-ink-3"> appel{done > 1 ? "s" : ""} aujourd&apos;hui</span>
                    </p>
                    {paceLine && (
                        <p className={cn("mt-0.5 flex items-center gap-1.5 truncate text-[13px] font-medium", TONE_TEXT[paceTone])}>
                            <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[paceTone])} aria-hidden />
                            {paceLine}
                        </p>
                    )}
                </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">{actions}</div>
        </section>
    );
}

// ── End of day ───────────────────────────────────────────────────────────────

/** Once the report is owed: what the day was, and the one action that closes it. Never blocks the screen. */
export function EndOfDayCard({ done, onOpen }: { done: number; onOpen: () => void }) {
    return (
        <section aria-labelledby="eod-title" className="rounded-card border border-transparent bg-amber-50 p-4 shadow-edge motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
            <h2 id="eod-title" className="text-[15px] font-semibold text-ink">
                Votre journée
            </h2>
            <p className="mt-1 text-[13px] text-amber-900 text-pretty">
                <span className="font-semibold tabular-nums">{done}</span> appel{done > 1 ? "s" : ""} aujourd&apos;hui. Votre manager attend votre retour.
            </p>
            <button
                type="button"
                onClick={onOpen}
                className="mt-3 inline-flex h-9 items-center rounded-control bg-ink px-4 text-[14px] font-semibold text-surface transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink/90 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
                Faire mon retour
            </button>
        </section>
    );
}

// ── Queue list ───────────────────────────────────────────────────────────────

export interface QueueListRow {
    key: string;
    name: string;
    company: string | null;
    hint: RowHint;
    noPhone?: boolean;
}

export function QueueList({
    rows,
    activeKey,
    onOpen,
    loading,
    empty,
}: {
    rows: QueueListRow[];
    activeKey: string | null;
    onOpen: (key: string) => void;
    loading?: boolean;
    empty?: ReactNode;
}) {
    const listRef = useRef<HTMLUListElement>(null);
    // One tab stop for the whole queue (roving tabindex): Tab enters on the open or first
    // row, the arrows move between rows, Home / End jump, Entrée opens.
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const stopKey = rows.some((r) => r.key === focusKey) ? focusKey : rows.some((r) => r.key === activeKey) ? activeKey : rows[0]?.key ?? null;

    const moveFocus = (e: KeyboardEvent<HTMLUListElement>) => {
        const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
        if (!keys.includes(e.key) || rows.length === 0) return;
        e.preventDefault();
        const current = rows.findIndex((r) => r.key === (document.activeElement as HTMLElement | null)?.dataset.row);
        const from = current < 0 ? 0 : current;
        const to =
            e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.min(Math.max(from + (e.key === "ArrowDown" ? 1 : -1), 0), rows.length - 1);
        const key = rows[to].key;
        setFocusKey(key);
        listRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`)?.focus();
    };

    // Keep the open prospect in view as J / K move through the queue.
    useEffect(() => {
        if (!activeKey) return;
        const el = listRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(activeKey)}"]`);
        el?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }, [activeKey]);

    if (loading) {
        return (
            <ul className="space-y-1 px-2" aria-busy="true" aria-label="Chargement de la file">
                {Array.from({ length: 9 }).map((_, i) => (
                    <li key={i} className="flex h-14 items-center gap-3 rounded-[14px] px-2.5">
                        <span className="size-8 shrink-0 animate-pulse rounded-full bg-surface-3" />
                        <span className="flex-1 space-y-2">
                            <span className="block h-3 w-2/3 animate-pulse rounded bg-surface-3" />
                            <span className="block h-2.5 w-1/3 animate-pulse rounded bg-surface-3" />
                        </span>
                    </li>
                ))}
            </ul>
        );
    }
    if (rows.length === 0) return <>{empty}</>;

    return (
        <ul ref={listRef} onKeyDown={moveFocus} className="space-y-0.5 px-2 pb-3" aria-label={`Prospects à appeler, ${rows.length}`}>
            {rows.map((r) => {
                const on = r.key === activeKey;
                return (
                    <li key={r.key}>
                        <button
                            type="button"
                            data-row={r.key}
                            tabIndex={r.key === stopKey ? 0 : -1}
                            onFocus={() => setFocusKey(r.key)}
                            onClick={() => onOpen(r.key)}
                            aria-current={on ? "true" : undefined}
                            className={cn(
                                // 56 px rows, 14 px radius; the avatar is round, so no radius to nest.
                                "group flex h-14 w-full items-center gap-3 rounded-[14px] border-[1.5px] px-2.5 text-left",
                                "transition-[background-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                on ? "border-ink bg-surface shadow-edge-lift" : "border-transparent hover:bg-surface",
                            )}
                        >
                            <span
                                className={cn(
                                    "grid size-8 shrink-0 place-items-center rounded-full text-[12px] font-semibold transition-colors duration-150",
                                    on ? "bg-ink text-surface" : "bg-surface-2 text-ink-2 group-hover:bg-surface-3",
                                )}
                                aria-hidden
                            >
                                {initialsOf(r.name)}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[14px] font-semibold leading-tight text-ink">{r.name}</span>
                                <span className="mt-1 block truncate text-[13px] leading-tight text-ink-3">{r.company ?? "Appel au standard"}</span>
                            </span>
                            <span className="sr-only">, </span>
                            <span className={cn("flex max-w-[44%] shrink-0 items-center gap-1.5 text-[12px] font-semibold", TONE_TEXT[r.hint.tone])}>
                                <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[r.hint.tone])} aria-hidden />
                                <span className="truncate">{r.hint.text}</span>
                            </span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}

// ── Empty stage ──────────────────────────────────────────────────────────────

export function EmptyStage({
    next,
    facts,
    onAuto,
    canAuto,
    empty,
}: {
    next: { name: string; company: string | null; hint: RowHint; onOpen: () => void } | null;
    facts: { label: string; value: string }[];
    onAuto?: () => void;
    canAuto?: boolean;
    /** What to show when the queue is empty: a reason and its action. */
    empty?: ReactNode;
}) {
    return (
        <div className="flex h-full items-center justify-center overflow-y-auto px-8 py-10">
            <div className="w-full max-w-[520px]">
                {next ? (
                    <>
                        <p className="text-[13px] font-medium text-ink-3">Prochain prospect</p>
                        <div className="mt-3 rounded-card border border-transparent bg-surface p-6 shadow-edge motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300">
                            <div className="flex items-center gap-4">
                                <span className="grid size-14 shrink-0 place-items-center rounded-full bg-surface-2 text-[18px] font-semibold text-ink-2" aria-hidden>
                                    {initialsOf(next.name)}
                                </span>
                                <div className="min-w-0">
                                    <p className="truncate text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">{next.name}</p>
                                    {next.company && <p className="mt-1 truncate text-[15px] text-ink-3">{next.company}</p>}
                                </div>
                            </div>
                            <p className={cn("mt-5 flex items-center gap-2 text-[14px] font-semibold", TONE_TEXT[next.hint.tone])}>
                                <span className={cn("size-2 rounded-full", TONE_DOT[next.hint.tone])} aria-hidden />
                                {next.hint.text}
                            </p>
                            <div className="mt-6 flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={next.onOpen}
                                    aria-keyshortcuts="Enter"
                                    autoFocus
                                    className="inline-flex h-12 items-center gap-2 rounded-full bg-ink ps-6 pe-5 text-[15px] font-semibold text-surface shadow-edge-lift transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink/90 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 motion-reduce:transition-none"
                                >
                                    Ouvrir la fiche
                                    <ArrowRight size={18} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                </button>
                                {canAuto && onAuto && (
                                    <button
                                        type="button"
                                        onClick={onAuto}
                                        className="inline-flex h-12 items-center gap-2 rounded-full border border-transparent bg-surface ps-4 pe-5 text-[15px] font-medium text-ink-2 shadow-edge transition-[background-color,color,transform] duration-150 hover:bg-surface-2 hover:text-ink active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none"
                                    >
                                        <Play size={16} strokeWidth={1.75} absoluteStrokeWidth className="translate-x-px" aria-hidden />
                                        Mode auto
                                    </button>
                                )}
                                <span className="ms-auto hidden items-center gap-1.5 text-[12px] text-ink-3 sm:inline-flex" aria-hidden>
                                    ou <Kbd>Entrée</Kbd>
                                </span>
                            </div>
                        </div>
                    </>
                ) : (
                    empty
                )}

                {facts.length > 0 && (
                    <dl className="mt-6 grid grid-cols-3 gap-2">
                        {facts.map((f) => (
                            <div key={f.label} className="rounded-panel bg-surface-2/70 px-3 py-3">
                                <dt className="text-[12px] text-ink-3">{f.label}</dt>
                                <dd className="mt-1 text-[20px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">{f.value}</dd>
                            </div>
                        ))}
                    </dl>
                )}

                <p className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-ink-3">
                    <span className="inline-flex items-center gap-1.5">
                        <Kbd>J</Kbd>
                        <Kbd>K</Kbd>
                        suivant, précédent
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Kbd>1</Kbd>à<Kbd>6</Kbd>
                        résultat
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Kbd>/</Kbd>
                        rechercher
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Kbd>B</Kbd>
                        brief
                    </span>
                </p>
            </div>
        </div>
    );
}
