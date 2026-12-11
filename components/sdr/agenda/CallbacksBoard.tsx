"use client";

// ============================================
// RAPPELS — the callbacks as an agenda, not a table.
// Grouped by when they are due (en retard, maintenant, aujourd'hui, demain,
// plus tard, sans date), each row reads time, person, why (the note) and
// offers the call plus the four outcomes that close it. One click on the
// person opens the full prospect pane.
//
// Grouping follows lib/callbacks/due.ts (the same rule as the rail badge and
// the statistics). `now` ticks every 30 s while the tab is visible, so a
// rappel moves from « Plus tard aujourd'hui » to « Maintenant » on its own.
// ============================================

import { DateRangePicker, rangeLabel } from "@/components/ui/DateRangePicker";
import Link from "next/link";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { CalendarCheck2, Loader2, Phone, PhoneMissed, Search, ThumbsUp, TimerReset, X } from "@/components/icons";
import { ContextSelect } from "@/components/sdr/ActionQueueToolbar";
import { LoadError } from "@/components/ui/LoadError";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { CALLBACK_BUCKET_LABELS, callbackBucket, type CallbackBucket } from "@/lib/callbacks/due";
import { cn } from "@/lib/utils";

export interface BoardCallback {
    id: string;
    callbackDate?: string | null;
    note?: string | null;
    contact?: { firstName?: string | null; lastName?: string | null; title?: string | null; phone?: string | null; company?: { name?: string | null } | null } | null;
    company?: { name?: string | null; phone?: string | null } | null;
    mission?: { name: string } | null;
    sdr?: { id: string; name: string | null };
    orphan?: boolean;
}

/** Board order of the groups, from the most urgent. */
export const BUCKET_ORDER: CallbackBucket[] = ["late", "now", "today", "tomorrow", "later", "undated"];

export const nameOf = (cb: BoardCallback) =>
    (cb.contact ? `${cb.contact.firstName ?? ""} ${cb.contact.lastName ?? ""}`.trim() : "") || cb.company?.name || cb.contact?.company?.name || "Prospect";
export const companyOf = (cb: BoardCallback) => (cb.contact ? cb.contact.company?.name ?? cb.company?.name ?? null : null);
const phoneOf = (cb: BoardCallback) => cb.contact?.phone || cb.company?.phone || null;

/** The rows the search keeps: the board and its statistics read the same list. */
function matchesSearch(cb: BoardCallback, search: string): boolean {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const digits = q.replace(/\D/g, "");
    const hay = `${nameOf(cb)} ${companyOf(cb) ?? ""} ${cb.note ?? ""} ${cb.mission?.name ?? ""}`.toLowerCase();
    const tel = (phoneOf(cb) ?? "").replace(/\D/g, "");
    return hay.includes(q) || (digits.length >= 3 && tel.includes(digits));
}

/** Under the time: the weekday within the week around today, else day and month. */
function dayLabel(d: Date, now: Date): string {
    const closeBy = Math.abs(now.getTime() - d.getTime()) < 6 * 86_400_000;
    return d.toLocaleDateString("fr-FR", closeBy ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" });
}

/** `now`, refreshed every 30 s while the tab is visible and at once when it comes back. */
function useTickingNow(intervalMs = 30_000): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const tick = () => {
            if (document.visibilityState === "visible") setNow(new Date());
        };
        const id = window.setInterval(tick, intervalMs);
        document.addEventListener("visibilitychange", tick);
        return () => {
            window.clearInterval(id);
            document.removeEventListener("visibilitychange", tick);
        };
    }, [intervalMs]);
    return now;
}

function lateBy(d: Date, now: Date): string {
    const mins = Math.round((now.getTime() - d.getTime()) / 60000);
    if (mins < 60) return `${mins} min de retard`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h de retard`;
    const days = Math.round(hours / 24);
    return `${days} j de retard`;
}

const ROUND =
    "grid size-9 shrink-0 place-items-center rounded-full border border-transparent bg-surface text-ink-3 shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] disabled:opacity-40 disabled:active:scale-100 [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none";

export function CallbacksBoard({
    callbacks,
    totalCount,
    loading,
    error,
    onRetry,
    retrying = false,
    missions,
    missionId,
    onMission,
    lists,
    listId,
    onList,
    dateFrom,
    dateTo,
    onDateFrom,
    onDateTo,
    showOthers,
    onShowOthers,
    submittingId,
    onOpen,
    onDial,
    onMeeting,
    onInterested,
    onNoAnswer,
    onReschedule,
    onStats,
    onClearFilters,
}: {
    callbacks: BoardCallback[];
    /** How many rappels exist for these filters (the list may be capped). */
    totalCount?: number;
    loading: boolean;
    error: string | null;
    onRetry: () => void;
    retrying?: boolean;
    missions: { id: string; name: string }[];
    missionId?: string;
    onMission: (id: string) => void;
    lists: { id: string; name: string }[];
    listId?: string;
    onList: (id: string) => void;
    dateFrom: string;
    dateTo: string;
    onDateFrom: (v: string) => void;
    onDateTo: (v: string) => void;
    showOthers: boolean;
    onShowOthers: (v: boolean) => void;
    submittingId?: string | null;
    onOpen: (cb: BoardCallback) => void;
    onDial: (e: MouseEvent<HTMLAnchorElement>, cb: BoardCallback) => void;
    onMeeting: (cb: BoardCallback) => void;
    onInterested: (cb: BoardCallback) => void;
    onNoAnswer: (cb: BoardCallback) => void;
    onReschedule: (cb: BoardCallback) => void;
    /** Opens the statistics on the rows the board shows (filters and search applied). */
    onStats: (shown: BoardCallback[]) => void;
    /** Clears mission, list and period at once. */
    onClearFilters: () => void;
}) {
    const [search, setSearch] = useState("");
    const now = useTickingNow();

    const shown = useMemo(() => callbacks.filter((cb) => matchesSearch(cb, search)), [callbacks, search]);

    const groups = useMemo(() => {
        const by = new Map<CallbackBucket, BoardCallback[]>();
        for (const cb of shown) {
            const g = callbackBucket(cb.callbackDate, now);
            by.set(g, [...(by.get(g) ?? []), cb]);
        }
        for (const list of by.values()) {
            list.sort((a, b) => (a.callbackDate ? new Date(a.callbackDate).getTime() : Infinity) - (b.callbackDate ? new Date(b.callbackDate).getTime() : Infinity));
        }
        return BUCKET_ORDER.map((id) => ({ id, label: CALLBACK_BUCKET_LABELS[id], items: by.get(id) ?? [] })).filter((g) => g.items.length > 0);
    }, [shown, now]);

    const total = shown.length;
    const lateCount = groups.find((g) => g.id === "late")?.items.length ?? 0;

    // Filters kept from an earlier visit must be visible, with one way out.
    const missionName = missionId ? missions.find((m) => m.id === missionId)?.name ?? "Mission choisie" : null;
    const listName = listId ? lists.find((l) => l.id === listId)?.name ?? "Liste choisie" : null;
    const periodName = dateFrom || dateTo ? rangeLabel(dateFrom, dateTo, "Période") : null;
    const activeFilters = [
        missionName && `Mission : ${missionName}`,
        listName && `Liste : ${listName}`,
        periodName && `Période : ${periodName}`,
    ].filter((f): f is string => !!f);
    const capped = typeof totalCount === "number" && totalCount > callbacks.length;

    return (
        <div className="mx-auto w-full max-w-[1120px] space-y-6">
            {/* Toolbar: search, scope, then the rest folded in « Période » */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[240px] flex-1">
                    <Search size={16} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Nom, société, numéro, note"
                        aria-label="Rechercher un rappel"
                        className={cn(FIELD_BASE, "h-10 pl-9 pr-9 text-[14px] [&::-webkit-search-cancel-button]:hidden")}
                    />
                    {search && (
                        <button type="button" onClick={() => setSearch("")} aria-label="Effacer la recherche" className={cn("absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}>
                            <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                        </button>
                    )}
                </div>
                <ContextSelect
                    label="Mission"
                    value={missionId ?? ""}
                    onChange={onMission}
                    options={[{ value: "", label: "Toutes les missions" }, ...missions.map((m) => ({ value: m.id, label: m.name }))]}
                    className="h-10 max-w-[240px] [&_select]:h-10"
                />
                {(lists.length > 0 || !!listId) && (
                    <ContextSelect
                        label="Liste"
                        value={listId ?? ""}
                        onChange={onList}
                        options={[{ value: "", label: "Toutes les listes" }, ...lists.map((l) => ({ value: l.id, label: l.name }))]}
                        className="max-w-[200px] [&_select]:h-10"
                    />
                )}
                <div className="flex h-10 items-center gap-1 rounded-control bg-surface-2 p-1" role="group" aria-label="Rappels affichés">
                    {[
                        { v: false, label: "Les miens" },
                        { v: true, label: "Toute l'équipe" },
                    ].map((o) => (
                        <button
                            key={o.label}
                            type="button"
                            aria-pressed={showOthers === o.v}
                            onClick={() => onShowOthers(o.v)}
                            className={cn(
                                "h-8 rounded-lg px-3 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150",
                                FOCUS_RING,
                                showOthers === o.v ? "bg-surface text-ink shadow-edge" : "text-ink-3 hover:text-ink",
                            )}
                        >
                            {o.label}
                        </button>
                    ))}
                </div>
                <DateRangePicker
                    from={dateFrom}
                    to={dateTo}
                    allowOpen
                    clearable
                    onChange={(from, to) => { onDateFrom(from); onDateTo(to); }}
                    placeholder="Période"
                    className={cn("h-10 rounded-control border border-transparent bg-surface px-3.5 text-[14px] font-medium text-ink-2 shadow-edge transition-colors duration-150 hover:bg-surface-2 hover:text-ink", FOCUS_RING, (dateFrom || dateTo) && "text-primary-800")}
                >
                    {rangeLabel(dateFrom, dateTo, "Période")}
                </DateRangePicker>
                <button type="button" onClick={() => onStats(shown)} className={cn("h-10 rounded-control px-3 text-[14px] font-medium text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink", FOCUS_RING)}>
                    Statistiques
                </button>
            </div>

            {activeFilters.length > 0 && (
                <div className="-mt-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-2" role="status">
                    <span className="text-ink-3">Filtres actifs :</span>
                    {activeFilters.map((f) => (
                        <span key={f} className="max-w-[320px] truncate rounded-full bg-surface-2 px-2.5 py-1 font-medium" title={f}>
                            {f}
                        </span>
                    ))}
                    <button
                        type="button"
                        onClick={onClearFilters}
                        className={cn("inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 font-medium text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-ink active:scale-[0.96] motion-reduce:active:scale-100", FOCUS_RING)}
                    >
                        <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                        Effacer les filtres
                    </button>
                </div>
            )}

            {capped && !loading && !error && (
                <p className="-mt-3 text-[13px] text-ink-3">
                    <span className="tabular-nums">{callbacks.length}</span> rappels affichés sur <span className="tabular-nums">{totalCount}</span>. Choisissez une mission ou une période pour voir les autres.
                </p>
            )}

            {/* Jump links: how much is where */}
            {!loading && !error && total > 0 && (
                <nav aria-label="Aller à" className="flex flex-wrap gap-2">
                    {groups.map((g) => (
                        <a
                            key={g.id}
                            href={`#rappels-${g.id}`}
                            className={cn(
                                "inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium transition-colors duration-150",
                                FOCUS_RING,
                                g.id === "late" ? "bg-danger-soft text-danger-ink hover:bg-danger-soft/70" : g.id === "now" ? "bg-warning-soft text-warning-ink hover:bg-warning-soft/70" : "bg-surface-2 text-ink-2 hover:bg-surface-3",
                            )}
                        >
                            {g.label}
                            <span className="font-semibold tabular-nums">{g.items.length}</span>
                        </a>
                    ))}
                </nav>
            )}

            {loading ? (
                <ul className="space-y-2" aria-busy="true" aria-label="Chargement des rappels">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <li key={i} className="h-[76px] animate-pulse rounded-panel bg-surface-2" />
                    ))}
                </ul>
            ) : error ? (
                <LoadError what="vos rappels" onRetry={onRetry} retrying={retrying} />
            ) : total === 0 ? (
                <div className="rounded-card border border-dashed border-line px-6 py-14 text-center">
                    <p className="text-[20px] font-semibold text-ink">{search ? "Aucun rappel ne correspond" : activeFilters.length > 0 ? "Aucun rappel avec ces filtres" : "Aucun rappel à faire"}</p>
                    <p className="mx-auto mt-1 max-w-[44ch] text-[14px] text-ink-3 text-pretty">
                        {search ? "Modifiez la recherche ou les filtres." : activeFilters.length > 0 ? "Effacez les filtres pour revoir tous vos rappels." : "Les rappels que vous planifiez depuis un appel apparaissent ici, rangés par heure."}
                    </p>
                    {!search && activeFilters.length > 0 && (
                        <button type="button" onClick={onClearFilters} className={cn("mt-5 inline-flex h-10 items-center rounded-control bg-ink px-4 text-[14px] font-semibold text-surface transition-colors hover:bg-ink/90 active:scale-[0.96] motion-reduce:active:scale-100", FOCUS_RING)}>
                            Effacer les filtres
                        </button>
                    )}
                    {!search && activeFilters.length === 0 && (
                        <Link href="/sdr/action" className={cn("mt-5 inline-flex h-10 items-center rounded-control bg-ink px-4 text-[14px] font-semibold text-surface transition-colors hover:bg-ink/90", FOCUS_RING)}>
                            Ouvrir le poste d&apos;appel
                        </Link>
                    )}
                </div>
            ) : (
                <div className="space-y-8">
                    {lateCount > 0 && <p className="sr-only" role="status">{`${lateCount} rappel${lateCount > 1 ? "s" : ""} en retard`}</p>}
                    {groups.map((g) => (
                        <section key={g.id} id={`rappels-${g.id}`} aria-labelledby={`rappels-${g.id}-h`} className="scroll-mt-20">
                            <h2 id={`rappels-${g.id}-h`} className="mb-3 flex items-baseline gap-2 text-[16px] font-semibold text-ink">
                                {g.label}
                                <span className="text-[13px] font-medium text-ink-3 tabular-nums">{g.items.length}</span>
                            </h2>
                            <ul className="space-y-2">
                                {g.items.map((cb) => {
                                    const d = cb.callbackDate ? new Date(cb.callbackDate) : null;
                                    const phone = phoneOf(cb);
                                    const busy = submittingId === cb.id;
                                    const name = nameOf(cb);
                                    const company = companyOf(cb);
                                    return (
                                        <li key={cb.id}>
                                            <article
                                                aria-label={`${name}, ${g.label}${d ? `, ${d.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}` : ""}`}
                                                className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-panel border border-transparent bg-surface px-4 py-3.5 shadow-edge transition-shadow duration-150 hover:shadow-edge-hover md:grid-cols-[64px_minmax(0,1fr)_auto]"
                                            >
                                                <div className="text-center">
                                                    <p className={cn("text-[16px] font-semibold leading-none tabular-nums", g.id === "late" ? "text-danger-ink" : g.id === "now" ? "text-warning-ink" : "text-ink")}>
                                                        {d ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : <span className="text-[12px] font-medium text-ink-3">À fixer</span>}
                                                    </p>
                                                    {d && (g.id === "later" || g.id === "late") && (
                                                        <p className="mt-1.5 text-[12px] leading-none text-ink-3 tabular-nums">{dayLabel(d, now)}</p>
                                                    )}
                                                </div>

                                                <button type="button" onClick={() => onOpen(cb)} className={cn("min-w-0 rounded-lg text-left", FOCUS_RING)}>
                                                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
                                                        <span title={name} className="truncate text-[16px] font-semibold text-ink hover:underline hover:underline-offset-4">{name}</span>
                                                        {company && <span title={company} className="truncate text-[13px] text-ink-3">{company}</span>}
                                                    </span>
                                                    {cb.note && <span title={cb.note} className="mt-1 block truncate text-[13px] text-ink-2">{cb.note}</span>}
                                                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
                                                        {g.id === "late" && d && <span className="font-semibold text-danger-ink">{lateBy(d, now)}</span>}
                                                        {cb.mission?.name && <span title={cb.mission.name} className="truncate">{cb.mission.name}</span>}
                                                        {showOthers && cb.sdr?.name && <span>De {cb.sdr.name}</span>}
                                                        {cb.orphan && <span className="rounded-full bg-warning-soft px-2 py-px font-medium text-warning-ink">À reprendre</span>}
                                                    </span>
                                                </button>

                                                <div className="col-span-2 flex items-center gap-1.5 md:col-span-1 md:justify-end">
                                                    {phone ? (
                                                        <a
                                                            href={`tel:${phone}`}
                                                            data-softphone="managed"
                                                            onClick={(e) => onDial(e, cb)}
                                                            className={cn(
                                                                "inline-flex h-9 items-center gap-2 rounded-full bg-success ps-3 pe-4 text-[13px] font-semibold text-white shadow-edge transition-[filter,transform] duration-150 hover:brightness-110 active:scale-[0.96]",
                                                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success focus-visible:ring-offset-2",
                                                            )}
                                                        >
                                                            <Phone size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                                            Appeler
                                                        </a>
                                                    ) : (
                                                        <span className="px-2 text-[12px] text-ink-3">Sans numéro</span>
                                                    )}
                                                    <span className="mx-1 h-5 w-px bg-line" aria-hidden />
                                                    {busy && <Loader2 size={16} className="animate-spin text-ink-3" aria-label="Enregistrement" />}
                                                    <button type="button" disabled={busy} onClick={() => onMeeting(cb)} aria-label={`RDV pris avec ${name}`} title="RDV pris" className={cn(ROUND, FOCUS_RING)}>
                                                        <CalendarCheck2 size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                                                    </button>
                                                    <button type="button" disabled={busy} onClick={() => onInterested(cb)} aria-label={`${name} intéressé`} title="Intéressé" className={cn(ROUND, FOCUS_RING)}>
                                                        <ThumbsUp size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                                                    </button>
                                                    <button type="button" disabled={busy} onClick={() => onNoAnswer(cb)} aria-label={`${name} ne répond pas`} title="Ne répond pas" className={cn(ROUND, FOCUS_RING)}>
                                                        <PhoneMissed size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                                                    </button>
                                                    <button type="button" disabled={busy} onClick={() => onReschedule(cb)} aria-label={`Reprogrammer le rappel de ${name}`} title="Reprogrammer" className={cn(ROUND, FOCUS_RING)}>
                                                        <TimerReset size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                                                    </button>
                                                </div>
                                            </article>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
