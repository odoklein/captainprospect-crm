"use client";

// ============================================
// CALL INSIGHTS — live transcript and AI summary of a softphone call.
// Shared by the SDR's call dock (live) and the manager's call journal (after).
// ============================================

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Check, Copy, ListChecks, ShieldAlert, Sparkles } from "@/components/icons";
import { cn } from "@/lib/utils";
import { QUALIFICATION_LABELS, type CallAiSummary, type Qualification, type SummaryState } from "@/lib/telephony/summary-shape";
import { StatusLabel } from "@/components/calls/StatusLabel";
import { statusColor, statusLabel } from "@/lib/statuses/catalog";

export interface TranscriptLine {
    id?: string;
    speaker: "sdr" | "prospect" | string;
    text: string;
    at: string;
}

// ── polling ─────────────────────────────────────────────────────────────────

interface TranscriptPayload {
    live: boolean;
    /** arrivedAt: when this browser received the line (its own clock). */
    lines: (TranscriptLine & { id: string; receivedAt: string; arrivedAt?: number })[];
    summary: SummaryState;
}

const TERMINAL = new Set<SummaryState["status"]>(["done", "skipped", "failed"]);

type TranscriptSnapshot = { lines: TranscriptPayload["lines"]; summary: SummaryState; live: boolean };

interface Feed {
    snap: TranscriptSnapshot;
    listeners: Set<(s: TranscriptSnapshot) => void>;
    stop: () => void;
}

/** One poller per call, shared by every component following it (dock, Mode Focus…). */
const feeds = new Map<string, Feed>();

function openFeed(callId: string): Feed {
    const existing = feeds.get(callId);
    if (existing) return existing;

    let cancelled = false;
    const controller = new AbortController();
    let since: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let endedAt: number | null = null;
    const feed: Feed = {
        snap: { lines: [], summary: { status: "none" }, live: true },
        listeners: new Set(),
        stop: () => {
            cancelled = true;
            controller.abort();
            if (timer) clearTimeout(timer);
        },
    };
    const emit = (next: TranscriptSnapshot) => {
        feed.snap = next;
        feed.listeners.forEach((l) => l(next));
    };
    const schedule = (ms: number) => {
        if (!cancelled) timer = setTimeout(tick, ms);
    };
    const tick = async () => {
        try {
            const res = await fetch(`/api/telephony/calls/${callId}/transcript${since ? `?since=${encodeURIComponent(since)}` : ""}`, { signal: controller.signal });
            const json = await res.json();
            if (cancelled) return;
            if (!json?.success) return schedule(4000);
            const data = json.data as TranscriptPayload;
            let lines = feed.snap.lines;
            if (data.lines.length) {
                since = data.lines[data.lines.length - 1].receivedAt;
                const seen = new Set(lines.map((l) => l.id));
                const arrivedAt = Date.now();
                lines = [...lines, ...data.lines.filter((l) => !seen.has(l.id)).map((l) => ({ ...l, arrivedAt }))];
            }
            emit({ lines, summary: data.summary, live: data.live });
            if (!data.live && endedAt === null) endedAt = Date.now();
            const settled = !data.live && TERMINAL.has(data.summary.status);
            const expired = endedAt !== null && Date.now() - endedAt > 150_000;
            // Right after the hang-up the SDR is waiting for the summary: ask every second, then ease off.
            const justEnded = endedAt !== null && Date.now() - endedAt < 20_000;
            if (!settled && !expired) schedule(data.live ? 1500 : justEnded ? 1000 : 3000);
        } catch {
            schedule(4000);
        }
    };
    feeds.set(callId, feed);
    void tick();
    return feed;
}

/**
 * Follows a softphone call's transcript and summary. Polls every 1.5 s while
 * the call is live, then every 3 s until the summary settles (2½ min at most).
 * Components following the same call share one poller.
 */
export function useCallTranscript(callId: string | null, enabled: boolean): TranscriptSnapshot {
    const [current, setCurrent] = useState<{ callId: string; snap: TranscriptSnapshot } | null>(null);

    useEffect(() => {
        if (!callId || !enabled) return;
        const feed = openFeed(callId);
        const listener = (snap: TranscriptSnapshot) => setCurrent({ callId, snap });
        feed.listeners.add(listener);
        listener(feed.snap);
        return () => {
            feed.listeners.delete(listener);
            if (feed.listeners.size === 0) {
                feed.stop();
                feeds.delete(callId);
            }
        };
    }, [callId, enabled]);

    return enabled && callId && current?.callId === callId
        ? current.snap
        : { lines: [], summary: { status: "none" }, live: true };
}

// ── transcript ──────────────────────────────────────────────────────────────

/** Wraps case-insensitive matches of `term` in <mark>. */
export function Highlighted({ text, term }: { text: string; term?: string }) {
    const t = term?.trim();
    if (!t || t.length < 2) return <>{text}</>;
    const parts = text.split(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
    return (
        <>
            {parts.map((part, i) =>
                i % 2 === 1 ? (
                    <mark key={i} className="rounded-sm bg-warning-soft px-0.5 text-ink">
                        {part}
                    </mark>
                ) : (
                    part
                ),
            )}
        </>
    );
}

function clock(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function TranscriptView({
    lines,
    names,
    live,
    startedAt,
    className,
    emptyText = "Aucune transcription pour cet appel.",
    highlight,
}: {
    lines: TranscriptLine[];
    names: { sdr: string; prospect: string };
    live?: boolean;
    /** Call start on the SERVER clock, for mm:ss offsets. Defaults to the first line (never mix in the browser clock). */
    startedAt?: string | number | null;
    className?: string;
    emptyText?: string;
    /** Search term to highlight in the lines. */
    highlight?: string;
}) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const stickRef = useRef(true);

    // Follow new lines while the reader is at the bottom; leave them alone if they scrolled up.
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (el && stickRef.current) el.scrollTop = el.scrollHeight;
    }, [lines.length]);

    const origin = startedAt != null ? new Date(startedAt).getTime() : lines[0] ? new Date(lines[0].at).getTime() : 0;

    return (
        <div
            ref={scrollRef}
            onScroll={(e) => {
                const el = e.currentTarget;
                stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
            className={cn("overflow-y-auto", className)}
            aria-live={live ? "polite" : undefined}
        >
            {lines.length === 0 ? (
                <p className="px-1 py-6 text-center text-[12px] text-ink-3">{emptyText}</p>
            ) : (
                <ol className="space-y-3">
                    {lines.map((l, i) => {
                        const sdr = l.speaker === "sdr";
                        const sameAsPrev = i > 0 && lines[i - 1].speaker === l.speaker;
                        return (
                            <li key={l.id ?? `${l.at}-${i}`} className={cn("cp-rise grid grid-cols-[44px_1fr] gap-2", sameAsPrev && "-mt-1.5")}>
                                <span className="pt-0.5 text-right text-[10px] tabular-nums text-ink-4">
                                    {sameAsPrev ? "" : clock(new Date(l.at).getTime() - origin)}
                                </span>
                                <div className="min-w-0">
                                    {!sameAsPrev && (
                                        <p className={cn("mb-0.5 text-[11px] font-semibold", sdr ? "text-primary-soft-ink" : "text-ink")}>
                                            {sdr ? names.sdr : l.speaker === "mixed" ? "Conversation (enregistrement)" : names.prospect}
                                        </p>
                                    )}
                                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-2">
                                        <Highlighted text={l.text} term={highlight} />
                                    </p>
                                </div>
                            </li>
                        );
                    })}
                    {live && (
                        <li className="grid grid-cols-[44px_1fr] gap-2" aria-hidden>
                            <span />
                            <span className="flex h-4 items-center gap-1">
                                {[0, 150, 300].map((d) => (
                                    <span key={d} className="h-1 w-1 rounded-full bg-ink-4 animate-pulse" style={{ animationDelay: `${d}ms` }} />
                                ))}
                            </span>
                        </li>
                    )}
                </ol>
            )}
        </div>
    );
}

// ── AI summary ──────────────────────────────────────────────────────────────

export function summaryAsText(s: CallAiSummary): string {
    const block = (title: string, items: string[]) => (items.length ? `\n\n${title} :\n${items.map((x) => `• ${x}`).join("\n")}` : "");
    const qual = s.qualification
        ? (Object.keys(QUALIFICATION_LABELS) as (keyof Qualification)[]).filter((k) => s.qualification[k]).map((k) => `${QUALIFICATION_LABELS[k]} : ${s.qualification[k]}`)
        : [];
    return `${s.summary}${block("Points clés", s.keyPoints)}${block("Objections", s.objections)}${block("Prochaines étapes", s.nextSteps)}${block("Qualification", qual)}`;
}

function Section({ icon: Icon, title, items, order = 0 }: { icon: typeof ListChecks; title: string; items: string[]; order?: number }) {
    if (items.length === 0) return null;
    return (
        <section className="cp-rise" style={{ ["--i" as string]: order }}>
            <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                <Icon className="h-3.5 w-3.5" aria-hidden />
                {title}
                <span className="font-medium tabular-nums text-ink-4">{items.length}</span>
            </h4>
            <ul className="space-y-1">
                {items.map((x, i) => (
                    <li key={i} className="flex gap-2 text-[13px] leading-snug text-ink-2">
                        <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink-4" aria-hidden />
                        {x}
                    </li>
                ))}
            </ul>
        </section>
    );
}

function QualificationGrid({ q }: { q: Qualification | undefined }) {
    if (!q) return null;
    const keys = (Object.keys(QUALIFICATION_LABELS) as (keyof Qualification)[]).filter((k) => q[k]);
    if (keys.length === 0) return null;
    return (
        <section className="cp-rise" style={{ ["--i" as string]: 4 }}>
            <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Qualification</h4>
            <dl className="divide-y divide-line-subtle rounded-control border border-line-subtle">
                {keys.map((k) => (
                    <div key={k} className="grid grid-cols-[112px_1fr] gap-3 px-3 py-1.5 text-[13px]">
                        <dt className="text-ink-3">{QUALIFICATION_LABELS[k]}</dt>
                        <dd className="text-ink">{q[k]}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

export function AiSummaryView({
    state,
    className,
    resolveStatus,
    onApplyStatus,
}: {
    state: SummaryState;
    className?: string;
    /** Label/colour of a status code (the mission's configuration). */
    resolveStatus?: (code: string) => { label: string; color: string | null } | null;
    /** Shows « Appliquer » next to the suggested status. */
    onApplyStatus?: (code: string) => void;
}) {
    const [copied, setCopied] = useState(false);

    if (state.status === "none") return null;

    if (state.status === "pending") {
        return (
            <div className={cn("space-y-2", className)} aria-busy="true">
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse text-accent" aria-hidden />
                    Résumé en cours de rédaction…
                </p>
                {[92, 80, 64].map((w) => (
                    <div key={w} className="cp-shimmer h-2.5 rounded" style={{ width: `${w}%` }} />
                ))}
            </div>
        );
    }

    if (state.status === "skipped" || state.status === "failed") {
        return <p className={cn("text-[12px] text-ink-3", className)}>{state.reason}</p>;
    }

    const s = state.data;
    const suggested = s.suggestedStatus ? resolveStatus?.(s.suggestedStatus) ?? { label: statusLabel(s.suggestedStatus), color: statusColor(s.suggestedStatus) } : null;
    return (
        <div className={cn("space-y-4", className)}>
            {suggested && s.suggestedStatus && (
                <div className="cp-pop flex items-center gap-2 rounded-control border border-accent-200 bg-accent-50 px-3 py-2 text-[13px]">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                    <span className="text-ink-2">Statut suggéré</span>
                    <StatusLabel label={suggested.label} color={suggested.color} className="font-medium" />
                    {onApplyStatus && (
                        <button
                            type="button"
                            onClick={() => onApplyStatus(s.suggestedStatus!)}
                            className="ml-auto h-7 rounded-control bg-surface px-2.5 text-[12px] font-semibold text-ink shadow-card hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            Appliquer
                        </button>
                    )}
                </div>
            )}
            <div className="cp-rise flex items-start justify-between gap-3">
                <p className="text-[13px] leading-relaxed text-ink">{s.summary}</p>
                <button
                    type="button"
                    onClick={() => {
                        navigator.clipboard?.writeText(summaryAsText(s)).then(() => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1500);
                        });
                    }}
                    className="cp-press flex h-7 shrink-0 items-center gap-1 rounded-control border border-line px-2 text-[11px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    title="Copier le résumé (à coller dans la note)"
                >
                    {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copié" : "Copier"}
                </button>
            </div>
            <Section icon={ListChecks} title="Points clés" items={s.keyPoints} order={1} />
            <Section icon={ShieldAlert} title="Objections" items={s.objections} order={2} />
            <Section icon={ArrowRight} title="Prochaines étapes" items={s.nextSteps} order={3} />
            <QualificationGrid q={s.qualification} />
        </div>
    );
}
