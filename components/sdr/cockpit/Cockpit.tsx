"use client";

// ============================================
// SDR COCKPIT — the calling screen as one surface:
//   MissionCard — head of the queue: mission, today's goal ring, brief, tasks.
//   QueueList   — the prospects to call, one 48 px row each, one hint per row.
//   EmptyStage  — the centre when no prospect is open: who is next, one button,
//                 and the quick-access cards (components/sdr/home/QuickAccess.tsx).
// The prospect pane itself (UnifiedActionDrawer, docked) fills the centre once
// a row is open; see app/sdr/action/page.tsx.
// ============================================

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Play } from "@/components/icons";
import { Kbd } from "@/components/ui";
import { useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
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
    const r = 14;
    const c = 2 * Math.PI * r;
    const pct = goal > 0 ? Math.min(done / goal, 1) : 0;
    return (
        <svg width="36" height="36" viewBox="0 0 36 36" className="shrink-0 -rotate-90" aria-hidden>
            <circle cx="18" cy="18" r={r} fill="none" strokeWidth="4" className="stroke-surface-3" />
            <circle
                cx="18"
                cy="18"
                r={r}
                fill="none"
                strokeWidth="4"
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
    doneLoading = false,
    goal,
    paceLine,
    paceTone = "neutral",
    actions,
}: {
    /** The mission select. */
    picker: ReactNode;
    /** Calls made today (the pace API); null while unknown: no figure is shown, never a guess. */
    done: number | null;
    /** The day's figure is still loading: a placeholder bar instead of nothing. */
    doneLoading?: boolean;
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
            {/* 12 px inset around 12 px controls: 24 px card radius. Mission and its tools
                on one line, the day's progress under it. */}
            <div className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">{picker}</div>
                {actions}
            </div>
            {(done !== null || doneLoading || paceLine) && (
            <div className="mt-2.5 flex items-center gap-3 px-1">
                {goal > 0 && done !== null && <GoalRing done={done} goal={goal} />}
                <div className="min-w-0 flex-1">
                    {done === null ? (
                        doneLoading && (
                            <p className="flex h-[18px] items-center" role="status" aria-label="Chargement des appels du jour">
                                <span className="block h-3 w-32 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" aria-hidden />
                            </p>
                        )
                    ) : (
                        <p className="text-[13px] font-semibold leading-snug text-ink tabular-nums">
                            {done}
                            {goal > 0 && <span className="font-medium text-ink-3"> sur {goal}</span>}
                            <span className="font-medium text-ink-3"> appel{done > 1 ? "s" : ""} aujourd&apos;hui</span>
                        </p>
                    )}
                    {paceLine && (
                        <p className={cn("mt-0.5 flex items-center gap-1.5 truncate text-[12px] font-medium", TONE_TEXT[paceTone])}>
                            <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[paceTone])} aria-hidden />
                            {paceLine}
                        </p>
                    )}
                </div>
            </div>
            )}
        </section>
    );
}

// ── End of day ───────────────────────────────────────────────────────────────

/**
 * Once the report is owed: what the day was, and the one action that closes it. Never blocks the screen.
 * `done`: today's calls from the pace API; null while unknown, then the count is left out.
 */
export function EndOfDayCard({ done, onOpen }: { done: number | null; onOpen: () => void }) {
    return (
        <section aria-labelledby="eod-title" className="rounded-card border border-transparent bg-warning-soft p-4 shadow-edge motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
            <h2 id="eod-title" className="text-[14px] font-semibold text-ink">
                Votre journée
            </h2>
            <p className="mt-1 text-[13px] text-warning-ink text-pretty">
                {done !== null && (
                    <>
                        <span className="font-semibold tabular-nums">{done}</span> appel{done > 1 ? "s" : ""} aujourd&apos;hui.{" "}
                    </>
                )}
                Votre manager attend votre retour.
            </p>
            <button
                type="button"
                onClick={onOpen}
                className="mt-3 inline-flex h-8 items-center rounded-control bg-ink px-3.5 text-[13px] font-semibold text-surface transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink/90 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 motion-reduce:transition-none"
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
    label,
    onIntent,
}: {
    rows: QueueListRow[];
    activeKey: string | null;
    onOpen: (key: string) => void;
    /** The pointer rests on a row (or focus reaches it): load it before the click. */
    onIntent?: (key: string) => void;
    loading?: boolean;
    empty?: ReactNode;
    /** Accessible name of the list; defaults to the queue's. */
    label?: string;
}) {
    const listRef = useRef<HTMLUListElement>(null);
    // A row is preloaded once the pointer has rested on it 120 ms (not while sweeping past).
    const intentTimer = useRef<number | undefined>(undefined);
    const intentStart = (key: string) => {
        if (!onIntent) return;
        window.clearTimeout(intentTimer.current);
        intentTimer.current = window.setTimeout(() => onIntent(key), 120);
    };
    const intentStop = () => window.clearTimeout(intentTimer.current);
    useEffect(() => () => window.clearTimeout(intentTimer.current), []);

    // Long queues are drawn 80 rows at a time, more as the end comes into view, so a
    // list of thousands opens as fast as a short one. The open row and End always fit.
    const PAGE = 80;
    const [drawn, setDrawn] = useState(PAGE);
    const activeAt = activeKey ? rows.findIndex((r) => r.key === activeKey) : -1;
    const shown = Math.min(rows.length, Math.max(drawn, activeAt + 20));
    const moreRef = useRef<HTMLLIElement>(null);
    useEffect(() => {
        const el = moreRef.current;
        if (!el) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setDrawn((n) => n + PAGE * 2);
        }, { rootMargin: "600px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [shown, rows.length]);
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
        if (to >= shown) setDrawn(to + PAGE);
        setFocusKey(key);
        // The row may only be drawn on the next frame (End on a long list).
        requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`)?.focus());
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
                    <li key={i} className="flex h-12 items-center gap-2.5 rounded-control px-2.5">
                        <span className="size-7 shrink-0 animate-pulse rounded-full bg-surface-3" />
                        <span className="flex-1 space-y-1.5">
                            <span className="block h-2.5 w-2/3 animate-pulse rounded bg-surface-3" />
                            <span className="block h-2 w-1/3 animate-pulse rounded bg-surface-3" />
                        </span>
                    </li>
                ))}
            </ul>
        );
    }
    if (rows.length === 0) return <>{empty}</>;

    return (
        <ul ref={listRef} onKeyDown={moveFocus} className="space-y-0.5 px-2 pb-3" aria-label={label ?? `Prospects à appeler, ${rows.length}`}>
            {rows.slice(0, shown).map((r) => {
                const on = r.key === activeKey;
                return (
                    <li key={r.key}>
                        <button
                            type="button"
                            data-row={r.key}
                            tabIndex={r.key === stopKey ? 0 : -1}
                            onPointerEnter={() => intentStart(r.key)}
                            onPointerLeave={intentStop}
                            onFocus={() => {
                                setFocusKey(r.key);
                                intentStart(r.key);
                            }}
                            onClick={() => onOpen(r.key)}
                            aria-current={on ? "true" : undefined}
                            className={cn(
                                // 48 px rows, control radius; the avatar is round, so no radius to nest.
                                "group flex h-12 w-full items-center gap-2.5 rounded-control border-[1.5px] px-2.5 text-left",
                                "transition-[background-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                on ? "border-ink bg-surface shadow-edge-lift" : "border-transparent hover:bg-surface",
                            )}
                        >
                            <span
                                className={cn(
                                    "grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold transition-colors duration-150",
                                    on ? "bg-ink text-surface" : "bg-surface-2 text-ink-2 group-hover:bg-surface-3",
                                )}
                                aria-hidden
                            >
                                {initialsOf(r.name)}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-semibold leading-tight text-ink">{r.name}</span>
                                <span className="mt-0.5 block truncate text-[12px] leading-tight text-ink-3">{r.company ?? "Appel au standard"}</span>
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
            {shown < rows.length && <li ref={moreRef} aria-hidden className="h-12" />}
        </ul>
    );
}

// ── Empty stage ──────────────────────────────────────────────────────────────

/**
 * The centre while no prospect is open, so the first screen after login: a greeting,
 * « Ma file » (the next prospect and the one filled button), then `quickAccess`.
 */
export function EmptyStage({
    firstName,
    next,
    remaining,
    treated,
    loading,
    onAuto,
    canAuto,
    empty,
    quickAccess,
}: {
    firstName?: string | null;
    next: { name: string; company: string | null; hint: RowHint; onOpen: () => void } | null;
    /** Prospects left in the queue as filtered. */
    remaining: number;
    /** Results recorded since the page opened. */
    treated: number;
    /** The queue is still loading: no « empty » message yet. */
    loading?: boolean;
    onAuto?: () => void;
    canAuto?: boolean;
    /** What to show when the queue is empty: a reason and its action. */
    empty?: ReactNode;
    quickAccess?: ReactNode;
}) {
    const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    // Single keys off (Paramètres > Raccourcis clavier): no key hints, no announced shortcut.
    const keysOn = useSingleKeyShortcuts();
    return (
        // m-auto on the child, not items-center: a short window scrolls from the top instead of cutting it.
        <div className="flex h-full overflow-y-auto overscroll-contain px-6 py-6">
            <div className="m-auto w-full max-w-[680px]">
                <header className="flex items-baseline justify-between gap-4 px-1">
                    <h1 className="truncate text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">{firstName ? `Bonjour ${firstName}` : "Bonjour"}</h1>
                    <p className="shrink-0 text-[13px] text-ink-3 first-letter:uppercase">{today}</p>
                </header>

                <div className="mt-3">
                    {next ? (
                        <section aria-labelledby="ma-file-titre" className="rounded-card border border-transparent bg-surface p-4 shadow-edge">
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 id="ma-file-titre" className="text-[13px] font-semibold text-ink">
                                    Ma file
                                </h2>
                                <p className="text-[12px] text-ink-3 tabular-nums">
                                    {remaining.toLocaleString("fr-FR")} à appeler
                                    {treated > 0 && `, ${treated} traité${treated > 1 ? "s" : ""}`}
                                </p>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
                                <div className="flex min-w-[200px] flex-1 items-center gap-3">
                                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-2 text-[14px] font-semibold text-ink-2" aria-hidden>
                                        {initialsOf(next.name)}
                                    </span>
                                    <div className="min-w-0">
                                        <p className="truncate text-[16px] font-semibold leading-snug tracking-[-0.01em] text-ink">{next.name}</p>
                                        <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px]">
                                            {next.company && <span className="truncate text-ink-3">{next.company}</span>}
                                            <span className={cn("flex shrink-0 items-center gap-1.5 font-semibold", TONE_TEXT[next.hint.tone])}>
                                                <span className={cn("size-1.5 rounded-full", TONE_DOT[next.hint.tone])} aria-hidden />
                                                {next.hint.text}
                                            </span>
                                        </p>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    {canAuto && onAuto && (
                                        <button
                                            type="button"
                                            onClick={onAuto}
                                            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-transparent bg-surface ps-3 pe-3.5 text-[13px] font-medium text-ink-2 shadow-edge transition-[background-color,color,scale] duration-150 hover:bg-surface-2 hover:text-ink active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none"
                                        >
                                            <Play size={14} strokeWidth={1.75} absoluteStrokeWidth className="translate-x-px" aria-hidden />
                                            Mode auto
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={next.onOpen}
                                        aria-keyshortcuts={keysOn ? "Enter" : undefined}
                                        autoFocus
                                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink ps-4 pe-3.5 text-[13px] font-semibold text-surface shadow-edge-lift transition-[scale,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink/90 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 motion-reduce:transition-none"
                                    >
                                        Ouvrir la fiche
                                        <ArrowRight size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                    </button>
                                </div>
                            </div>
                        </section>
                    ) : loading ? (
                        <div className="rounded-card border border-transparent bg-surface p-4 shadow-edge" role="status" aria-label="Chargement de la file">
                            <span className="block h-3 w-16 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
                            <span className="mt-4 flex items-center gap-3">
                                <span className="size-11 shrink-0 animate-pulse rounded-full bg-surface-3 motion-reduce:animate-none" />
                                <span className="flex-1 space-y-2">
                                    <span className="block h-3.5 w-2/5 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
                                    <span className="block h-3 w-1/4 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
                                </span>
                            </span>
                        </div>
                    ) : (
                        empty
                    )}
                </div>

                {quickAccess && <div className="mt-2.5">{quickAccess}</div>}

                {keysOn && (
                <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[12px] text-ink-3">
                    <span className="inline-flex items-center gap-1.5">
                        <Kbd>Entrée</Kbd>
                        ouvrir
                    </span>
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
                )}
            </div>
        </div>
    );
}

// ── Queue width ──────────────────────────────────────────────────────────────

// v2 (2026-12-12): the queue got wider; older, narrower saved widths start again from the new default.
const QUEUE_W_KEY = "cp.queue.width.v2";
const QUEUE_W = { min: 300, max: 640, base: 420, step: 16 };
/** The pane keeps at least this much room beside the rail and the queue. */
const PANE_MIN = 560;

function clampQueueWidth(w: number): number {
    const room = typeof window === "undefined" ? QUEUE_W.max : window.innerWidth - 72 - PANE_MIN;
    const max = Math.max(QUEUE_W.min, Math.min(QUEUE_W.max, room));
    return Math.round(Math.min(Math.max(w, QUEUE_W.min), max));
}

/**
 * The queue's right edge: drag it, or focus it and use the arrows (Maj for bigger
 * steps, Début and Fin for the limits); a double click restores the default.
 * The width lives in --cp-queue-w on the root, read by the queue and the pane, and
 * is remembered in this browser.
 */
export function QueueResizer() {
    // The cockpit renders on the client only after its data loads, so storage is readable here.
    const [width, setWidth] = useState(() => {
        try {
            const stored = typeof window === "undefined" ? 0 : Number(localStorage.getItem(QUEUE_W_KEY));
            return stored ? clampQueueWidth(stored) : QUEUE_W.base;
        } catch {
            return QUEUE_W.base;
        }
    });
    const drag = useRef<{ x: number; from: number; live: number } | null>(null);

    useEffect(() => {
        const onResize = () => setWidth((w) => clampQueueWidth(w));
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    useEffect(() => {
        const root = document.documentElement;
        root.style.setProperty("--cp-queue-w", `${width}px`);
        return () => {
            root.style.removeProperty("--cp-queue-w");
        };
    }, [width]);

    const commit = (w: number) => {
        const next = clampQueueWidth(w);
        setWidth(next);
        try {
            localStorage.setItem(QUEUE_W_KEY, String(next));
        } catch {
            /* this visit only */
        }
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const step = e.shiftKey ? QUEUE_W.step * 3 : QUEUE_W.step;
        const next =
            e.key === "ArrowLeft" ? width - step
            : e.key === "ArrowRight" ? width + step
            : e.key === "Home" ? QUEUE_W.min
            : e.key === "End" ? QUEUE_W.max
            : null;
        if (next === null) return;
        e.preventDefault();
        commit(next);
    };

    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Largeur de la file d'appels"
            aria-valuemin={QUEUE_W.min}
            aria-valuemax={QUEUE_W.max}
            aria-valuenow={width}
            aria-valuetext={`${width} pixels`}
            tabIndex={0}
            title="Glisser pour élargir la file, double clic pour revenir à la largeur normale"
            onKeyDown={onKeyDown}
            onDoubleClick={() => commit(QUEUE_W.base)}
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { x: e.clientX, from: width, live: width };
                document.documentElement.dataset.cpResizing = "";
            }}
            onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                // Straight to the CSS variable while dragging: no React render per pixel.
                d.live = clampQueueWidth(d.from + e.clientX - d.x);
                document.documentElement.style.setProperty("--cp-queue-w", `${d.live}px`);
            }}
            onPointerUp={() => {
                const d = drag.current;
                drag.current = null;
                delete document.documentElement.dataset.cpResizing;
                if (d) commit(d.live);
            }}
            onPointerCancel={() => {
                const d = drag.current;
                drag.current = null;
                delete document.documentElement.dataset.cpResizing;
                if (d) commit(d.live);
            }}
            className="cp-queue-resizer group/resize absolute inset-y-0 right-0 z-20 hidden w-2 cursor-col-resize touch-none select-none focus-visible:outline-none lg:block"
        >
            {/* The edge itself, lit while hovered, focused or dragged; a grip in the middle. */}
            <span className="absolute inset-y-0 right-0 w-0.5 bg-transparent transition-colors duration-150 group-hover/resize:bg-primary/40 group-focus-visible/resize:bg-focus group-active/resize:bg-primary" aria-hidden />
            <span className="absolute right-0 top-1/2 h-8 w-1.5 -translate-y-1/2 rounded-full bg-surface opacity-0 shadow-edge transition-opacity duration-150 group-hover/resize:opacity-100 group-focus-visible/resize:opacity-100" aria-hidden />
        </div>
    );
}
