"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { Card, Badge, Button, DataTable, useToast, TableSkeleton, EmptyState } from "@/components/ui";
import type { Column } from "@/components/ui/DataTable";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);
import {
    DateRangeFilter,
    getPresetRange,
    toISO,
    type DateRangeValue,
    type DateRangePreset,
} from "@/components/dashboard/DateRangeFilter";
import {
    History,
    Filter,
    RefreshCw,
    Loader2,
    User,
    Building2,
    Phone,
    Mail,
    Linkedin,
    Eye,
    Calendar,
    Clock,
    ChevronDown,
} from "@/components/icons";
import { formatCallbackDateTime } from "@/lib/utils/parseDateFromNote";
import { ACTION_RESULT_LABELS, CHANNEL_LABELS } from "@/lib/types";
import type { ActionResult, Channel } from "@/lib/types";
import { cn } from "@/lib/utils";
import { HistoryJournal } from "@/components/sdr/history/HistoryJournal";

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

// ============================================
// HELPERS
// ============================================

function formatActionDateTime(iso: string): string {
    return new Date(iso).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
        hour12: false,
    });
}

function formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return secs > 0 ? `${mins} min ${secs}s` : `${mins} min`;
}

const RESULT_BADGE_COLORS: Record<string, string> = {
    NO_RESPONSE: "bg-slate-100 text-slate-700 border-slate-200",
    BAD_CONTACT: "bg-red-50 text-red-700 border-red-200",
    INTERESTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    CALLBACK_REQUESTED: "bg-amber-50 text-amber-700 border-amber-200",
    MEETING_BOOKED: "bg-primary-50 text-primary-700 border-primary-200",
    MEETING_CANCELLED: "bg-red-50 text-red-600 border-red-200",
    DISQUALIFIED: "bg-slate-50 text-slate-600 border-slate-200",
    ENVOIE_MAIL: "bg-blue-50 text-blue-700 border-blue-200",
};

const CHANNEL_ICONS = {
    CALL: Phone,
    EMAIL: Mail,
    LINKEDIN: Linkedin,
};

const PRESET_LABELS: Record<DateRangePreset, string> = {
    last7: "7 derniers jours",
    last4weeks: "4 dernières semaines",
    lastMonth: "Mois dernier",
    last6months: "6 derniers mois",
    last12months: "12 derniers mois",
    monthToDate: "Mois en cours",
    quarterToDate: "Trimestre en cours",
    yearToDate: "Année en cours",
    allTime: "Tout",
};

// ============================================
// SDR HISTORY PAGE
// ============================================

export default function SDRHistoryPage() {
    const { error: showError } = useToast();
    const [actions, setActions] = useState<HistoryAction[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [missions, setMissions] = useState<Mission[]>([]);

    const [dateRange, setDateRange] = useState<DateRangeValue>(() => {
        const { start, end } = getPresetRange("last12months");
        return { preset: "last12months", startDate: toISO(start), endDate: toISO(end) };
    });
    const [dateFilterOpen, setDateFilterOpen] = useState(false);
    const dateFilterRef = useRef<HTMLDivElement>(null);
    const [selectedMissionId, setSelectedMissionId] = useState<string>("");
    const [selectedResult, setSelectedResult] = useState<string>("");
    const [selectedChannel, setSelectedChannel] = useState<string>("");
    const [unifiedDrawerOpen, setUnifiedDrawerOpen] = useState(false);
    const [unifiedDrawerContactId, setUnifiedDrawerContactId] = useState<string | null>(null);
    const [unifiedDrawerCompanyId, setUnifiedDrawerCompanyId] = useState<string>("");
    const [unifiedDrawerMissionId, setUnifiedDrawerMissionId] = useState<string | undefined>();
    const [unifiedDrawerMissionName, setUnifiedDrawerMissionName] = useState<string | undefined>();

    const fetchAbortRef = useRef<AbortController | null>(null);
    const fetchHistory = useCallback(async () => {
        fetchAbortRef.current?.abort();
        const controller = new AbortController();
        fetchAbortRef.current = controller;
        const signal = controller.signal;
        try {
            setIsLoading(true);
            setFetchError(null);
            let start = dateRange.startDate;
            let end = dateRange.endDate;
            if (!start || !end) {
                const r = getPresetRange((dateRange.preset as DateRangePreset) || "last12months");
                start = toISO(r.start);
                end = toISO(r.end);
            }
            const params = new URLSearchParams();
            params.set("period", "all");
            params.set("limit", "300");
            if (start) params.set("dateFrom", new Date(start).toISOString());
            if (end) params.set("dateTo", new Date(end + "T23:59:59.999").toISOString());
            if (selectedMissionId) params.set("missionId", selectedMissionId);
            if (selectedResult) params.set("result", selectedResult);
            if (selectedChannel) params.set("channel", selectedChannel);
            const res = await fetch(`/api/sdr/actions?${params.toString()}`, { signal });
            const json = await res.json();
            if (signal.aborted) return;
            if (json.success) {
                setActions(json.data);
            } else {
                setFetchError(json.error || "Impossible de charger l'historique");
                showError(json.error || "Impossible de charger l'historique");
            }
        } catch (err) {
            if ((err as Error).name === "AbortError") return;
            console.error("Failed to fetch history:", err);
            setFetchError("Impossible de charger l'historique");
            showError("Impossible de charger l'historique");
        } finally {
            if (!signal.aborted) setIsLoading(false);
            if (fetchAbortRef.current === controller) fetchAbortRef.current = null;
        }
    }, [dateRange, selectedMissionId, selectedResult, selectedChannel, showError]);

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
        if (!row.companyId) return;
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

    const filterSelect =
        "h-10 cursor-pointer appearance-none rounded-control border border-line bg-surface pl-3 pr-8 text-[14px] text-ink transition-colors duration-150 hover:bg-surface-2/60 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12";
    const selectWrap = (label: string, value: string, onChange: (v: string) => void, options: { value: string; label: string }[]) => (
        <label className="relative inline-flex">
            <span className="sr-only">{label}</span>
            <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(filterSelect, value && "border-primary-300 bg-primary-50/50 font-medium")}>
                {options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
            <ChevronDown size={16} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
        </label>
    );

    return (
        <div className="mx-auto w-full max-w-[1120px] space-y-6 animate-fade-in">
            {/* One row of filters: period, mission, status, channel, refresh */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative" ref={dateFilterRef}>
                    <button
                        type="button"
                        onClick={() => setDateFilterOpen((o) => !o)}
                        aria-expanded={dateFilterOpen}
                        aria-haspopup="dialog"
                        className="inline-flex h-10 items-center gap-2 rounded-control border border-transparent bg-surface px-3.5 text-[14px] font-medium text-ink shadow-edge transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        <Calendar size={16} strokeWidth={1.75} absoluteStrokeWidth className="text-ink-3" aria-hidden />
                        {dateRange.preset ? PRESET_LABELS[dateRange.preset] : "Plage de dates"}
                        <ChevronDown size={16} strokeWidth={1.75} absoluteStrokeWidth className={cn("text-ink-4 transition-transform duration-200", dateFilterOpen && "rotate-180")} aria-hidden />
                    </button>
                    {dateFilterOpen && (
                        <>
                            <div className="fixed inset-0 z-40" aria-hidden onClick={() => setDateFilterOpen(false)} />
                            <div className="absolute left-0 top-full z-50 mt-2 w-[min(360px,calc(100vw-2rem))]">
                                <DateRangeFilter value={dateRange} onChange={setDateRange} onClose={() => setDateFilterOpen(false)} isOpen={true} />
                            </div>
                        </>
                    )}
                </div>
                {selectWrap("Mission", selectedMissionId, setSelectedMissionId, [{ value: "", label: "Toutes les missions" }, ...missions.map((m) => ({ value: m.id, label: m.name }))])}
                {selectWrap("Statut", selectedResult, setSelectedResult, [
                    { value: "", label: "Tous les statuts" },
                    ...(Object.entries(ACTION_RESULT_LABELS) as [ActionResult, string][]).map(([value, label]) => ({ value, label })),
                ])}
                {selectWrap("Canal", selectedChannel, setSelectedChannel, [
                    { value: "", label: "Tous les canaux" },
                    ...(Object.entries(CHANNEL_LABELS) as [Channel, string][]).map(([value, label]) => ({ value, label })),
                ])}
                <span className="ms-auto text-[13px] text-ink-3 tabular-nums">
                    {actions.length} action{actions.length > 1 ? "s" : ""}
                </span>
                <button
                    type="button"
                    onClick={() => fetchHistory()}
                    disabled={isLoading}
                    aria-label="Actualiser"
                    title="Actualiser"
                    className="grid size-10 place-items-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {isLoading ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <RefreshCw size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />}
                </button>
            </div>

            {isLoading && actions.length === 0 ? (
                <div className="space-y-2" aria-busy="true" aria-label="Chargement de l'historique">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="h-14 animate-pulse rounded-panel bg-surface-2" />
                    ))}
                </div>
            ) : fetchError ? (
                <div className="rounded-card border border-dashed border-line px-6 py-10 text-center">
                    <p className="text-[16px] font-semibold text-ink">{fetchError}</p>
                    <p className="mt-1 text-[14px] text-ink-3">Vérifiez votre connexion, puis réessayez.</p>
                    <Button variant="secondary" onClick={() => { setFetchError(null); fetchHistory(); }} className="mt-4 gap-2">
                        <RefreshCw className="size-4" /> Réessayer
                    </Button>
                </div>
            ) : actions.length === 0 ? (
                <div className="rounded-card border border-dashed border-line px-6 py-14 text-center">
                    <p className="text-[18px] font-semibold text-ink">Aucune action sur cette période</p>
                    <p className="mx-auto mt-1 max-w-[44ch] text-[14px] text-ink-3 text-pretty">Changez la période ou les filtres. Chaque appel, email et statut que vous enregistrez s&apos;ajoute ici.</p>
                </div>
            ) : (
                <HistoryJournal actions={actions} onOpen={(a) => openDrawer(a as HistoryAction)} />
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
