"use client";

// ============================================
// HISTORIQUE — every action the SDR recorded, newest first, by Paris day.
//
// Filters live in the URL (du, au, mission, statut, canal, q) so Back and
// shared links restore them. The default period is the last 30 days. Rows come
// 100 at a time (« Charger plus »); the server sends the total and the count
// of each day, so the figures on screen are never the loaded slice passed off
// as the whole. The search runs on the server, over every matching action.
// ============================================

import { STATUS_FILTER_OPTIONS } from "@/lib/statuses/catalog";
import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { subDays } from "date-fns";
import { Button, DateRangePicker, LoadError, useToast } from "@/components/ui";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { Calendar, ChevronDown, Loader2, RefreshCw, Search, X } from "@/components/icons";
import { CHANNEL_LABELS } from "@/lib/types";
import type { Channel } from "@/lib/types";
import { cn } from "@/lib/utils";
import { dayKey } from "@/lib/date-picker/dates";
import { HistoryJournal, type JournalDayCounts } from "@/components/sdr/history/HistoryJournal";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);

// ============================================
// TYPES
// ============================================

interface Mission {
    id: string;
    name: string;
    client?: { name: string };
}

interface HistoryAction {
    id: string;
    contactId: string | null;
    companyId: string | null;
    result: string;
    resultLabel: string;
    channel: string;
    campaignName?: string;
    missionId?: string;
    missionName?: string;
    contactName?: string;
    companyName?: string;
    phone?: string;
    note?: string;
    createdAt: string;
    callbackDate: string | null;
    duration: number | null;
}

interface HistoryResponse {
    success: boolean;
    error?: string;
    data?: HistoryAction[];
    nextCursor?: string | null;
    total?: number;
    dayCounts?: { day: string; total: number; calls: number }[];
}

const PAGE_SIZE = 100;
const DEFAULT_DAYS = 30;
const SEARCH_DEBOUNCE_MS = 350;

const nf = new Intl.NumberFormat("fr-FR");
const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

// ============================================
// SDR HISTORY PAGE
// ============================================

export default function SDRHistoryPage() {
    return (
        <Suspense fallback={<HistorySkeleton />}>
            <HistoryPageInner />
        </Suspense>
    );
}

function HistorySkeleton() {
    return (
        <div className="mx-auto w-full max-w-[1120px] space-y-2" aria-busy="true" aria-label="Chargement de l'historique">
            {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-14 animate-pulse rounded-panel bg-surface-2 motion-reduce:animate-none" />
            ))}
        </div>
    );
}

function HistoryPageInner() {
    const { info: showInfo } = useToast();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    // The default period is fixed when the page opens, so it does not slide while it is used.
    const [defaults] = useState(() => {
        const today = new Date();
        return { from: dayKey(subDays(today, DEFAULT_DAYS - 1)), to: dayKey(today) };
    });

    // Absent from the URL → default; present but empty → no limit on that side.
    const from = searchParams.has("du") ? searchParams.get("du") ?? "" : defaults.from;
    const to = searchParams.has("au") ? searchParams.get("au") ?? "" : defaults.to;
    const missionId = searchParams.get("mission") ?? "";
    const result = searchParams.get("statut") ?? "";
    const channel = searchParams.get("canal") ?? "";
    const q = searchParams.get("q") ?? "";
    const isDefaultPeriod = from === defaults.from && to === defaults.to;
    const hasFilters = !isDefaultPeriod || !!missionId || !!result || !!channel || !!q;

    const setParams = useCallback(
        (patch: Record<string, string | null>) => {
            const next = new URLSearchParams(searchParams.toString());
            for (const [k, v] of Object.entries(patch)) {
                if (v === null) next.delete(k);
                else next.set(k, v);
            }
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [router, pathname, searchParams],
    );

    // Search box: typed locally, sent to the URL (and the server) after a pause.
    const [searchInput, setSearchInput] = useState(q);
    // Back / a link changed the URL: show its search (keeps a trailing space being typed).
    useEffect(() => {
        setSearchInput((current) => (current.trim() === q ? current : q));
    }, [q]);
    useEffect(() => {
        const typed = searchInput.trim();
        if (typed === q) return;
        const t = window.setTimeout(() => setParams({ q: typed || null }), SEARCH_DEBOUNCE_MS);
        return () => window.clearTimeout(t);
    }, [searchInput, q, setParams]);

    const [actions, setActions] = useState<HistoryAction[]>([]);
    const [total, setTotal] = useState<number | null>(null);
    const [dayCounts, setDayCounts] = useState<JournalDayCounts | null>(null);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [fetchError, setFetchError] = useState(false);
    const [loadMoreError, setLoadMoreError] = useState(false);
    const [missions, setMissions] = useState<Mission[]>([]);

    const [unifiedDrawerOpen, setUnifiedDrawerOpen] = useState(false);
    const [unifiedDrawerContactId, setUnifiedDrawerContactId] = useState<string | null>(null);
    const [unifiedDrawerCompanyId, setUnifiedDrawerCompanyId] = useState<string>("");
    const [unifiedDrawerMissionId, setUnifiedDrawerMissionId] = useState<string | undefined>();
    const [unifiedDrawerMissionName, setUnifiedDrawerMissionName] = useState<string | undefined>();

    const buildParams = useCallback(
        (cursor?: string) => {
            const params = new URLSearchParams();
            params.set("period", "all");
            params.set("limit", String(PAGE_SIZE));
            // Plain days: the server reads them as Paris days.
            if (from) params.set("dateFrom", from);
            if (to) params.set("dateTo", to);
            if (missionId) params.set("missionId", missionId);
            if (result) params.set("result", result);
            if (channel) params.set("channel", channel);
            if (q) params.set("q", q);
            if (cursor) params.set("cursor", cursor);
            else params.set("withTotals", "1");
            return params;
        },
        [from, to, missionId, result, channel, q],
    );

    const fetchAbortRef = useRef<AbortController | null>(null);
    const fetchHistory = useCallback(async () => {
        fetchAbortRef.current?.abort();
        const controller = new AbortController();
        fetchAbortRef.current = controller;
        const signal = controller.signal;
        try {
            setIsLoading(true);
            setFetchError(false);
            setLoadMoreError(false);
            const res = await fetch(`/api/sdr/actions?${buildParams().toString()}`, { signal });
            const json = (await res.json()) as HistoryResponse;
            if (signal.aborted) return;
            if (!json.success || !json.data) {
                setFetchError(true);
                return;
            }
            setActions(json.data);
            setNextCursor(json.nextCursor ?? null);
            setTotal(typeof json.total === "number" ? json.total : null);
            setDayCounts(json.dayCounts ? Object.fromEntries(json.dayCounts.map((d) => [d.day, { total: d.total, calls: d.calls }])) : null);
        } catch (err) {
            if ((err as Error).name === "AbortError") return;
            console.error("Failed to fetch history:", err);
            setFetchError(true);
        } finally {
            if (!signal.aborted) setIsLoading(false);
            if (fetchAbortRef.current === controller) fetchAbortRef.current = null;
        }
    }, [buildParams]);

    const loadMore = useCallback(async () => {
        if (!nextCursor || loadingMore) return;
        const controller = new AbortController();
        fetchAbortRef.current = controller;
        const signal = controller.signal;
        setLoadingMore(true);
        setLoadMoreError(false);
        try {
            const res = await fetch(`/api/sdr/actions?${buildParams(nextCursor).toString()}`, { signal });
            const json = (await res.json()) as HistoryResponse;
            if (signal.aborted) return;
            if (!json.success || !json.data) {
                setLoadMoreError(true);
                return;
            }
            const more = json.data;
            setActions((prev) => {
                const seen = new Set(prev.map((a) => a.id));
                return [...prev, ...more.filter((a) => !seen.has(a.id))];
            });
            setNextCursor(json.nextCursor ?? null);
        } catch (err) {
            if ((err as Error).name === "AbortError") return;
            setLoadMoreError(true);
        } finally {
            if (!signal.aborted) setLoadingMore(false);
            if (fetchAbortRef.current === controller) fetchAbortRef.current = null;
        }
    }, [nextCursor, loadingMore, buildParams]);

    useEffect(() => {
        fetch("/api/sdr/missions")
            .then((res) => res.json())
            .then((json) => {
                if (json.success && Array.isArray(json.data)) setMissions(json.data);
            })
            .catch(() => { });
    }, []);

    useEffect(() => {
        fetchHistory();
        return () => fetchAbortRef.current?.abort();
    }, [fetchHistory]);

    const openDrawer = (row: HistoryAction) => {
        if (!row.companyId) {
            showInfo("Fiche indisponible", "Cette action n'est rattachée à aucune société. Retrouvez le prospect depuis la recherche.");
            return;
        }
        setUnifiedDrawerContactId(row.contactId);
        setUnifiedDrawerCompanyId(row.companyId);
        setUnifiedDrawerMissionId(row.missionId);
        setUnifiedDrawerMissionName(row.missionName);
        setUnifiedDrawerOpen(true);
    };

    const closeUnifiedDrawer = () => {
        setUnifiedDrawerOpen(false);
        setUnifiedDrawerContactId(null);
        setUnifiedDrawerCompanyId("");
        setUnifiedDrawerMissionId(undefined);
        setUnifiedDrawerMissionName(undefined);
    };

    const loaded = actions.length;
    const countLabel = useMemo(() => {
        const all = total ?? loaded;
        if (total !== null && loaded < total) return `${nf.format(loaded)} sur ${nf.format(total)} ${plural(total, "action", "actions")}`;
        return `${nf.format(all)} ${plural(all, "action", "actions")}`;
    }, [total, loaded]);

    const periodLabel = isDefaultPeriod ? `${DEFAULT_DAYS} derniers jours` : !from && !to ? "Toute la période" : null;

    const filterSelect =
        "h-10 cursor-pointer appearance-none rounded-control border border-line bg-surface pl-3 pr-8 text-[14px] text-ink transition-colors duration-150 hover:bg-surface-2/60 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12";
    const selectWrap = (id: string, label: string, value: string, onChange: (v: string) => void, options: readonly { value: string; label: string }[]) => (
        <div className="relative inline-flex">
            <label htmlFor={id} className="sr-only">{label}</label>
            <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(filterSelect, value && "border-primary-300 bg-primary-50/50 font-medium")}>
                {options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
            <ChevronDown size={16} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
        </div>
    );

    return (
        <div className="mx-auto w-full max-w-[1120px] space-y-6 animate-fade-in motion-reduce:animate-none">
            {/* Filters: period, mission, status, channel, search, refresh */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                    <DateRangePicker
                        from={from}
                        to={to}
                        onChange={(f, t) => setParams({ du: f, au: t })}
                        max={defaults.to}
                        allowOpen
                        clearable
                        onClear={() => setParams({ du: "", au: "" })}
                        placeholder="Toute la période"
                        ariaLabel="Période"
                        note={`Sans choix, l'historique montre les ${DEFAULT_DAYS} derniers jours.`}
                        className={cn(
                            "inline-flex h-10 items-center gap-2 rounded-control border border-transparent bg-surface px-3.5 text-[14px] font-medium text-ink shadow-edge transition-colors duration-150 hover:bg-surface-2",
                            FOCUS_RING,
                        )}
                    >
                        {periodLabel ? (
                            <>
                                <Calendar size={16} strokeWidth={1.75} absoluteStrokeWidth className="text-ink-3" aria-hidden />
                                <span>{periodLabel}</span>
                            </>
                        ) : undefined}
                    </DateRangePicker>
                    {selectWrap("historique-mission", "Mission", missionId, (v) => setParams({ mission: v || null }), [{ value: "", label: "Toutes les missions" }, ...missions.map((m) => ({ value: m.id, label: m.name }))])}
                    {selectWrap("historique-statut", "Statut", result, (v) => setParams({ statut: v || null }), [
                        { value: "", label: "Tous les statuts" },
                        ...STATUS_FILTER_OPTIONS,
                    ])}
                    {selectWrap("historique-canal", "Canal", channel, (v) => setParams({ canal: v || null }), [
                        { value: "", label: "Tous les canaux" },
                        ...(Object.entries(CHANNEL_LABELS) as [Channel, string][]).map(([value, label]) => ({ value, label })),
                    ])}
                    {hasFilters && (
                        <Button variant="ghost" size="sm" onClick={() => router.replace(pathname, { scroll: false })}>
                            Réinitialiser les filtres
                        </Button>
                    )}
                    <span className="ms-auto text-[13px] text-ink-3 tabular-nums" aria-live="polite">
                        {isLoading && loaded === 0 ? "Chargement" : countLabel}
                    </span>
                    <button
                        type="button"
                        onClick={() => fetchHistory()}
                        disabled={isLoading}
                        aria-label="Actualiser l'historique"
                        title="Actualiser"
                        className={cn("grid size-10 place-items-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:opacity-50 active:scale-[0.96] motion-reduce:active:scale-100", FOCUS_RING)}
                    >
                        {isLoading ? <Loader2 size={16} absoluteStrokeWidth className="animate-spin motion-reduce:animate-none" aria-hidden /> : <RefreshCw size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />}
                    </button>
                </div>
                <div className="relative max-w-md">
                    <label htmlFor="historique-recherche" className="sr-only">Rechercher dans l&apos;historique</label>
                    <Search size={16} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
                    <input
                        id="historique-recherche"
                        type="search"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Nom, société ou note, sur toute la période choisie"
                        className={cn(FIELD_BASE, "h-10 pl-9 pr-9 text-[14px] [&::-webkit-search-cancel-button]:hidden")}
                    />
                    {searchInput && (
                        <button
                            type="button"
                            onClick={() => { setSearchInput(""); setParams({ q: null }); }}
                            aria-label="Effacer la recherche"
                            className={cn("absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-control text-ink-3 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}
                        >
                            <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                        </button>
                    )}
                </div>
            </div>

            {isLoading && loaded === 0 ? (
                <HistorySkeleton />
            ) : fetchError ? (
                <LoadError what="votre historique" onRetry={() => fetchHistory()} retrying={isLoading} />
            ) : loaded === 0 ? (
                <div className="rounded-card border border-transparent bg-surface px-6 py-14 text-center shadow-edge">
                    <p className="text-[16px] font-semibold text-ink">
                        {q ? `Aucune action ne contient « ${q} » sur cette période` : "Aucune action sur cette période"}
                    </p>
                    <p className="mx-auto mt-1 max-w-[48ch] text-[14px] text-ink-3 text-pretty">
                        Votre historique liste chaque appel, email et statut que vous enregistrez. Élargissez la période ou retirez des filtres.
                    </p>
                    {hasFilters && (
                        <Button variant="secondary" className="mt-4" onClick={() => router.replace(pathname, { scroll: false })}>
                            Réinitialiser les filtres
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    <HistoryJournal actions={actions} dayCounts={dayCounts} onOpen={(a) => openDrawer(a as HistoryAction)} />
                    {(nextCursor || loadMoreError) && (
                        <div className="flex flex-col items-center gap-2 pt-2">
                            <p className="text-[13px] text-ink-3 tabular-nums">{countLabel} affichées</p>
                            {loadMoreError && (
                                <p role="alert" className="text-[13px] font-medium text-danger-ink">
                                    La suite de l&apos;historique n&apos;a pas pu être chargée. Réessayez.
                                </p>
                            )}
                            <Button variant="secondary" onClick={loadMore} isLoading={loadingMore} disabled={loadingMore}>
                                Charger plus
                            </Button>
                        </div>
                    )}
                </>
            )}

            {unifiedDrawerOpen && unifiedDrawerCompanyId && (
                <UnifiedActionDrawer
                    isOpen={unifiedDrawerOpen}
                    onClose={closeUnifiedDrawer}
                    contactId={unifiedDrawerContactId}
                    companyId={unifiedDrawerCompanyId}
                    missionId={unifiedDrawerMissionId}
                    missionName={unifiedDrawerMissionName}
                    enableGooglePhoneLookup
                    onActionRecorded={fetchHistory}
                />
            )}
        </div>
    );
}
