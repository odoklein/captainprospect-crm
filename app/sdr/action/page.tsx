"use client";

import { useState, useEffect, useCallback, useRef, useMemo, useDeferredValue } from "react";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Mail,
    Linkedin,
    Building2,
    User,
    Clock,
    Calendar,
    XCircle,
    Ban,
    Loader2,
    RefreshCw,
    AlertCircle,
    Filter,
    RotateCcw,
    MessageSquare,
    PhoneCall,
    PhoneOff,
    BarChart2,
    Trash2,
    Send,
    ThumbsUp,
    Briefcase,
    Pause,
    Play,
    Ellipsis,
    Keyboard,
    Rows3,
    PanelsLeftRight,
} from "@/components/icons";
import { isCallActive, useIslandExtra, useSoftphone, type IslandAction } from "@/components/telephony/softphone-context";
import { useCallQualified } from "@/components/telephony/PostCallSuggestion";
import { Badge, Button, ConfirmModal, EmptyState, DataTable, LoadError, useToast, TableSkeleton, Modal } from "@/components/ui";
import type { Column } from "@/components/ui/DataTable";
import dynamic from "next/dynamic";
import { ScriptCompanionContent } from "@/components/sdr/ScriptCompanion";
import { AlreadyContactedModal, type AlreadyContactedInfo } from "@/components/sdr/AlreadyContactedModal";
import { ActionQueueToolbar, ContextSelect } from "@/components/sdr/ActionQueueToolbar";
import { LastExchangeCell, NextStepCell, OpenCell, PhoneCell, ProspectCell, type EmailOpenInfo } from "@/components/sdr/queue/QueueCells";
import { openedAgo } from "@/lib/sdr-queue/display";
import { QualificationExplain } from "@/components/sdr/focus/QualificationExplain";
import type { QualificationView } from "@/lib/qualification/types";
import { prefetchProspect } from "@/lib/sdr-queue/prospect-prefetch";
import { AppelerGuide, AppelerShortcutsSheet, useAppelerGuide, useQuestionMarkKey } from "@/components/sdr/queue/AppelerHelp";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/shadcn";
import { AbsentsToTreatButton, ABSENTS_TO_TREAT_QUERY_KEY, type AbsentToTreat } from "@/components/sdr/AbsentsToTreat";
import { BriefBanner, BriefButton, BriefSheet, HEADER_CONTROL, useMissionBrief } from "@/components/sdr/MissionBrief";
import { MyTasksButton } from "@/components/sdr/MyTasksButton";
import { QuickAccess, QuickAccessBar } from "@/components/sdr/home/QuickAccess";
import { CALLBACKS_DUE_KEY, MY_STATS_KEY, QUICK_ACCESS_KEY } from "@/components/sdr/home/data";
import { EmptyStage, EndOfDayCard, MissionCard, QueueList, type RowHint, QueueResizer } from "@/components/sdr/cockpit/Cockpit";
import { useSdrShell } from "@/components/layout/SdrShellContext";
import { useSdrPace } from "@/components/sdr/SdrPaceProvider";
import { shortLabel } from "@/components/drawers/ResultPicker";
import { relativeDay } from "@/components/drawers/ProspectFiche";
import { briefUpdatedLabel } from "@/components/missions/brief/BriefText";
import { DEFAULT_QUEUE_FILTERS, hasAnyQueueFilter, matchesQueueFilters, prepareSearch, type QueueFilters } from "@/lib/sdr-queue/queue-filters";
import type { PausedSummary } from "@/lib/sdr-queue/cooldown";
import { useSidebar } from "@/components/layout/SidebarProvider";
import type { ProspectHit } from "@/lib/search/prospects";
import { OPEN_PROSPECT_EVENT, takePendingProspect } from "@/lib/search/open-prospect";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);
import type { Channel } from "@/lib/types";
import { callStatus, canonicalStatus, STATUS_FILTER_OPTIONS, statusColor } from "@/lib/statuses/catalog";
import { ACTION_RESULT_LABELS, CHANNEL_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { matchesCallTarget } from "@/lib/telephony/client-state";
import { contactedWarningContext } from "@/lib/sdr-queue/last-action";
import { SDR_ACTION_QUEUES_KEY, sdrActionQueueKey, sdrClientBookingKey } from "@/lib/query-keys";
import { BULK_ACTIONS_MAX } from "@/lib/actions/bulk-limit";
import { noCallNote } from "@/lib/actions/no-call";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";

// ============================================
// SDR calling page (« Appeler »): one list of the prospects to call, the
// prospect pane docked on the right. Header: mission, brief, tasks, auto mode.
// ============================================

// ============================================
// TYPES
// ============================================

interface NextActionData {
    hasNext: boolean;
    message?: string;
    priority?: "CALLBACK" | "FOLLOW_UP" | "NEW" | "RETRY";
    missionName?: string;
    contact?: {
        id: string;
        firstName?: string;
        lastName?: string;
        title?: string;
        email?: string;
        phone?: string;
        linkedin?: string;
        status: string;
    } | null;
    company?: {
        id: string;
        name: string;
        industry?: string;
        website?: string;
        country?: string;
        phone?: string | null;
        /** Queue rows only: headcount / revenue read for the filters (#118). */
        size?: string | null;
        revenue?: string | null;
    };
    campaignId?: string;
    strategyName?: string | null;
    isInheritedStrategy?: boolean;
    sourceListId?: string | null;
    sourceListName?: string | null;
    channel?: Channel;
    script?: string;
    scriptAdditional?: string;
    scriptAiEnhanced?: string;
    scriptDefaultTab?: "base" | "additional" | "ai";
    clientBookingUrl?: string;
    clientInterlocuteurs?: Array<{
        id: string; firstName: string; lastName: string; title?: string;
        emails: Array<{ value: string; label: string; isPrimary: boolean }>;
        phones: Array<{ value: string; label: string; isPrimary: boolean }>;
        bookingLinks: Array<{ label: string; url: string; durationMinutes: number }>;
        isActive: boolean;
    }>;
    /** Commercial that owns the current list (or the mission default) — the
     *  booking view pre-selects and surfaces this commercial's calendar first. */
    preferredInterlocuteurId?: string | null;
    preferredInterlocuteurIds?: string[] | null;
    lastAction?: {
        result: string;
        note?: string | null;
        createdAt: string;
        callbackDate?: string | null;
        scope?: "CONTACT" | "COMPANY" | null;
    } | null;
    lastActionBy?: { id: string; name: string | null } | null;
    companyLastAction?: {
        result: string;
        note?: string | null;
        createdAt: string;
        sdrId?: string | null;
        sdrName?: string | null;
    } | null;
    /** Same number already dialed for another contact of this company (lib/sdr-queue/shared-phone). */
    sharedPhoneCall?: {
        calledAt: string;
        sdrId: string | null;
        sdrName: string | null;
        contactName: string | null;
    } | null;
}

interface Mission {
    id: string;
    name: string;
    channel: string;
    client: { name: string };
    defaultMailboxId?: string | null;
}

interface ListItem {
    id: string;
    name: string;
    mission: { id: string; name: string };
    contactsCount: number;
}

interface QueueItem {
    /** Explained qualification (lib/qualification); null when scoring is off or failed. */
    qualification?: QualificationView | null;
    contactId: string | null;
    companyId: string;
    contact: NextActionData["contact"] | null;
    company: NonNullable<NextActionData["company"]>;
    campaignId: string;
    channel: string;
    missionName: string;
    /// Commercial owning the row's list (or the mission default). Drives which
    /// calendar the booking drawer opens on — see BookingDrawer.
    preferredInterlocuteurId?: string | null;
    preferredInterlocuteurIds?: string[] | null;
    lastAction: NextActionData["lastAction"] | null;
    lastActionBy?: { id: string; name: string | null } | null;
    companyLastAction?: NextActionData["companyLastAction"] | null;
    hasCompanyHistory?: boolean;
    sharedPhoneCall?: NextActionData["sharedPhoneCall"];
    priority: string;
    /** Set when the prospect opened our email since the last action (priority EMAIL_OPENED). */
    emailOpen?: EmailOpenInfo | null;
    hasContactInfo?: boolean;
    _displayName?: string;
    _companyName?: string;
    _phone?: string | null;
    _email?: string | null;
    _searchNote?: string | null;
}

const RESULT_ICON_MAP: Record<string, React.ReactNode> = {
    NO_RESPONSE: <XCircle className="w-4 h-4" />,
    BAD_CONTACT: <Ban className="w-4 h-4" />,
    INTERESTED: <ThumbsUp className="w-4 h-4" />,
    CALLBACK_REQUESTED: <Clock className="w-4 h-4" />,
    MEETING_BOOKED: <Calendar className="w-4 h-4" />,
    MEETING_CANCELLED: <XCircle className="w-4 h-4" />,
    DISQUALIFIED: <XCircle className="w-4 h-4" />,
    ENVOIE_MAIL: <Mail className="w-4 h-4" />,
    MAIL_ENVOYE: <Send className="w-4 h-4" />,
    BARRAGE_STANDARD: <PhoneOff className="w-4 h-4" />,
    BARRAGE_SECRETAIRE: <PhoneOff className="w-4 h-4" />,
    NUMERO_KO: <PhoneOff className="w-4 h-4" />,
    FAUX_NUMERO: <PhoneOff className="w-4 h-4" />,
    INVALIDE: <Ban className="w-4 h-4" />,
    REFUS: <XCircle className="w-4 h-4" />,
    REFUS_ARGU: <XCircle className="w-4 h-4" />,
    REFUS_CATEGORIQUE: <XCircle className="w-4 h-4" />,
    RELANCE: <RotateCcw className="w-4 h-4" />,
    RAPPEL: <Clock className="w-4 h-4" />,
    PROJET_A_SUIVRE: <Briefcase className="w-4 h-4" />,
    MAUVAIS_INTERLOCUTEUR: <Ban className="w-4 h-4" />,
    MAIL_UNIQUEMENT: <Mail className="w-4 h-4" />,
    MAIL_DOC: <Mail className="w-4 h-4" />,
    HORS_CIBLE: <Ban className="w-4 h-4" />,
    GERE_PAR_SIEGE: <Building2 className="w-4 h-4" />,
    NOT_INTERESTED: <XCircle className="w-4 h-4" />,
    CONNECTION_SENT: <Linkedin className="w-4 h-4" />,
    MESSAGE_SENT: <Send className="w-4 h-4" />,
    REPLIED: <MessageSquare className="w-4 h-4" />,
};

/** "à 14:55", or "demain à 09:10" — a paused row comes back at most 24 h later. */
function formatReturnTime(iso: string): string {
    const d = new Date(iso);
    const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? `à ${time}` : `demain à ${time}`;
}

/** Why rows of one type are missing: called in the last 24 h, and when the first one is back. */
function pausedSentence(paused: PausedSummary | null, type: "contact" | "company"): string | null {
    if (!paused) return null;
    const count = type === "contact" ? paused.contacts : paused.companies;
    const nextAt = type === "contact" ? paused.nextContactAt : paused.nextCompanyAt;
    if (count <= 0 || !nextAt) return null;
    const when = formatReturnTime(nextAt);
    if (type === "contact") {
        return count > 1
            ? `${count} contacts déjà appelés dans les dernières 24 h sont en pause : ils reviennent automatiquement, le premier ${when}.`
            : `1 contact déjà appelé dans les dernières 24 h est en pause : il revient automatiquement ${when}.`;
    }
    return count > 1
        ? `${count} sociétés déjà appelées dans les dernières 24 h sont en pause : elles reviennent automatiquement, la première ${when}.`
        : `1 société déjà appelée dans les dernières 24 h est en pause : elle revient automatiquement ${when}.`;
}
/** « à 14:30 » today, « demain 09:00 », else « jeu. 12 ». */
function callbackWhen(d: Date): string {
    const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    if (d.toDateString() === today.toDateString()) return `à ${time}`;
    if (d.toDateString() === tomorrow.toDateString()) return `demain ${time}`;
    return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
}

/** Orange warning: this number was already dialed for another contact of the company. */
function sharedPhoneLabel(call: NonNullable<NextActionData["sharedPhoneCall"]>, currentUserId?: string): string {
    const when = new Date(call.calledAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
    const who = call.sdrId && call.sdrId === currentUserId ? "par vous" : call.sdrName ? `par ${call.sdrName}` : "";
    const via = call.contactName ? ` via ${call.contactName}` : " (appel entreprise)";
    return `Numéro déjà appelé${via} le ${when}${who ? ` ${who}` : ""}`;
}

// Same order as the queue: just opened our email, then never-called (lib/sdr-queue/queue-order).
const PRIORITY_LABELS: Record<string, { label: string; color: string }> = {
    EMAIL_OPENED: { label: "Mail ouvert", color: "bg-emerald-100 text-emerald-800 border-emerald-300 font-bold" },
    NEW: { label: "Nouveau", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    ABSENT_RDV: { label: "Absent au RDV", color: "bg-red-100 text-red-800 border-red-300 font-bold" },
    CALLBACK: { label: "Rappel", color: "bg-amber-50 text-amber-700 border-amber-200" },
    FOLLOW_UP: { label: "Suivi", color: "bg-blue-50 text-blue-700 border-blue-200" },
    RETRY: { label: "Relance", color: "bg-slate-50 text-slate-700 border-slate-200" },
};

// Stats modal body: summary + list of contacts with status (for Actions page)
function ActionStatsModalBody({
    items,
    loading,
    statusLabels,
    onRowClick,
    priorityLabels,
    resultIconMap,
    queueRowKey,
}: {
    items: QueueItem[];
    loading: boolean;
    statusLabels: Record<string, string>;
    onRowClick: (row: QueueItem) => void;
    priorityLabels: Record<string, { label: string; color: string }>;
    resultIconMap: Record<string, React.ReactNode>;
    queueRowKey: (row: QueueItem) => string;
}) {
    const byStatus = useMemo(() => {
        const map: Record<string, number> = {};
        items.forEach((row) => {
            const key = row.lastAction ? canonicalStatus(row.lastAction.result) : "NONE";
            map[key] = (map[key] ?? 0) + 1;
        });
        return map;
    }, [items]);
    const byPriority = useMemo(() => {
        const map: Record<string, number> = {};
        items.forEach((row) => {
            const key = row.priority ?? "";
            map[key] = (map[key] ?? 0) + 1;
        });
        return map;
    }, [items]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            </div>
        );
    }
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-neutral-100 border border-neutral-200 p-3">
                    <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wide">Total</p>
                    <p className="text-[24px] font-medium text-neutral-900 tabular-nums">{items.length}</p>
                </div>
                {Object.entries(priorityLabels).map(([key, { label, color }]) => (
                    <div key={key} className={cn("rounded-xl border p-3", color)}>
                        <p className="text-[11px] font-medium uppercase tracking-wide opacity-80">{label}</p>
                        <p className="text-[24px] font-medium tabular-nums">{byPriority[key] ?? 0}</p>
                    </div>
                ))}
            </div>
            <div>
                <h4 className="text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-2">Par statut</h4>
                <div className="flex flex-wrap gap-1.5">
                    <Badge className="bg-neutral-100 text-slate-600 border-neutral-200 text-xs">Jamais contacté: {byStatus["NONE"] ?? 0}</Badge>
                    {STATUS_FILTER_OPTIONS.filter((o) => callStatus(o.value) || byStatus[o.value]).map((o) => (
                        <Badge key={o.value} className="bg-neutral-100 text-slate-600 border-neutral-200 text-xs">{o.label}: {byStatus[o.value] ?? 0}</Badge>
                    ))}
                </div>
            </div>
            <div>
                <h4 className="text-sm font-semibold text-slate-700 mb-2">Tous les contacts</h4>
                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[320px] overflow-y-auto">
                    {items.length === 0 ? (
                        <p className="text-center py-8 text-slate-500 text-sm">Aucun contact dans cette vue.</p>
                    ) : (
                        <table className="bui-table w-full text-sm">
                            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                                <tr>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Contact / Société</th>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Statut</th>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Priorité</th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((row) => {
                                    const name = row._displayName ?? (row.contact ? `${row.contact.firstName ?? ""} ${row.contact.lastName ?? ""}`.trim() || row.company.name : row.company.name);
                                    const status = row.lastAction ? (statusLabels[row.lastAction.result] ?? row.lastAction.result) : "Jamais contacté";
                                    const pri = priorityLabels[row.priority];
                                    const isAbsent = row.priority === "ABSENT_RDV";
                                    return (
                                        <tr
                                            key={queueRowKey(row)}
                                            onClick={() => onRowClick(row)}
                                            className={cn(
                                                "border-b last:border-0 cursor-pointer transition-colors",
                                                isAbsent
                                                    ? "bg-red-50 border-red-100 hover:bg-red-100/80"
                                                    : "border-slate-100 hover:bg-primary-50/80"
                                            )}
                                        >
                                            <td className="py-2.5 px-3">
                                                <span className="font-medium text-slate-900">{name}</span>
                                                {row._companyName && row._companyName !== name && (
                                                    <span className="text-slate-500 text-xs block">{row._companyName}</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3">
                                                {row.lastAction ? (
                                                    <span className="inline-flex items-center gap-1">
                                                        {resultIconMap[row.lastAction.result]}
                                                        {status}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 italic">Jamais contacté</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 px-3">
                                                {pri ? <Badge className={cn("text-xs", pri.color)}>{pri.label}</Badge> : row.priority}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        </div>
    );
}

/**
 * Missions the SDR may pick: strictly today's planning (no fallback to the rest of
 * the week), or every running mission when they hold « changer de mission sans
 * planning » (the server sends the allowed set; /api/sdr/today-blocks).
 */
function selectableMissionIdsOf(data: {
    hasBlocksToday: boolean;
    todayMissionIds: string[];
    freeMissionSwitch?: boolean;
    allowedMissionIds?: string[];
}): Set<string> {
    if (data.freeMissionSwitch && data.allowedMissionIds) return new Set(data.allowedMissionIds);
    if (data.hasBlocksToday && data.todayMissionIds.length > 0) return new Set(data.todayMissionIds);
    return new Set<string>();
}

export default function SDRActionPage() {
    const { setCollapsed } = useSidebar();
    const { data: session } = useSession();
    const { success, error: showError } = useToast();
    const [actionsCompleted, setActionsCompleted] = useState(0);
    const [isSyncingCalls, setIsSyncingCalls] = useState(false);
    const [syncResult, setSyncResult] = useState<{ enriched: number; total: number } | null>(null);

    const [missions, setMissions] = useState<Mission[]>([]);
    const [lists, setLists] = useState<ListItem[]>([]);
    const [todayBlocksData, setTodayBlocksData] = useState<{
        todayBlocks: Array<{ id: string; startTime: string; endTime: string; mission: { id: string; name: string; channel: string } }>;
        todayMissionIds: string[];
        weekBlocks: Array<{ id: string; date: string; startTime: string; endTime: string; mission: { id: string; name: string; channel: string } }>;
        hasBlocksToday: boolean;
        freeMissionSwitch?: boolean;
        allowedMissionIds?: string[];
    } | null>(null);
    const [todayBlocksLoading, setTodayBlocksLoading] = useState(true);
    // Missions, lists or today's plan did not load: never read that as « no mission ».
    const [filtersError, setFiltersError] = useState(false);
    const [filtersAttempt, setFiltersAttempt] = useState(0);
    const retryFilters = useCallback(() => {
        setTodayBlocksLoading(true);
        setFiltersAttempt((n) => n + 1);
    }, []);
    const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
    const [selectedListId, setSelectedListIdState] = useState<string | null>(null);
    const setSelectedListId = useCallback((value: string | null | ((prev: string | null) => string | null)) => {
        setSelectedListIdState((prev) => {
            const next = typeof value === "function" ? value(prev) : value;
            if (typeof window !== "undefined") {
                if (next) localStorage.setItem("sdr_selected_list", next);
                else localStorage.removeItem("sdr_selected_list");
            }
            return next;
        });
    }, []);
    const [unifiedBookingDialogOpen, setUnifiedBookingDialogOpen] = useState(false);
    const [, setUnifiedAlloDialogOpen] = useState(false);

    // Layout: the cockpit (queue + prospect at the centre) or the full table (multi-select).
    const [layout, setLayoutState] = useState<"cockpit" | "table">(() => {
        try {
            return typeof window !== "undefined" && localStorage.getItem("sdr_calling_layout") === "table" ? "table" : "cockpit";
        } catch {
            return "cockpit";
        }
    });
    const queryClient = useQueryClient();
    // The API returns the full eligible queue; search and filters run client-side (see tableFilters).
    // Only the table shows the explained priority, about half of each row's weight: the cockpit asks for rows without it.
    const withQualification = layout === "table";
    const queueQueryKey = sdrActionQueueKey(selectedMissionId, selectedListId, "", withQualification);
    const mapQueueItems = useCallback((items: QueueItem[]) =>
        items.map((i) => ({
            ...i,
            _displayName: i.contact
                ? `${(i.contact.firstName || "").trim()} ${(i.contact.lastName || "").trim()}`.trim() || i.company.name
                : i.company.name,
            _companyName: i.company.name,
            _phone: i.contact?.phone || i.company?.phone || null,
            _email: i.contact?.email || null,
            _searchNote: i.lastAction?.note ?? null,
        })), []);
    const {
        data: queueData,
        isLoading: queueInitialLoading,
        isFetching: queueFetching,
        error: queueFetchError,
    } = useQuery({
        queryKey: queueQueryKey,
        queryFn: async ({ signal }) => {
            const params = new URLSearchParams();
            params.set("missionId", selectedMissionId!);
            if (selectedListId) params.set("listId", selectedListId);
            if (!withQualification) params.set("qualification", "0");
            const res = await fetch(`/api/sdr/action-queue?${params.toString()}`, { signal });
            const json = await res.json();
            if (!json.success || !json.data?.items) throw new Error(json.error || "Impossible de charger la liste de prospects");
            return {
                items: mapQueueItems(json.data.items as QueueItem[]),
                // Rows held back by the 24 h pause, for the empty state.
                paused: (json.data.paused ?? null) as PausedSummary | null,
            };
        },
        enabled: selectedMissionId !== null,
        // Cockpit <-> table on the same list: keep the rows on screen while the other shape loads.
        placeholderData: (prev, prevQuery) =>
            prevQuery && prevQuery.queryKey[2] === selectedMissionId && prevQuery.queryKey[3] === (selectedListId ?? "") ? prev : undefined,
    });
    const queueItems = useMemo(() => queueData?.items ?? [], [queueData]);
    const queuePaused = queueData?.paused ?? null;
    // Table view multi-select for bulk delete (disqualify)
    const [tableSelectedIds, setTableSelectedIds] = useState<Set<string>>(new Set());
    const [isBulkDisqualifying, setIsBulkDisqualifying] = useState(false);
    const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);

    // Table view filters (client-side on current queue) — contacts only by default
    const [tableFilters, setTableFilters] = useState<QueueFilters>(DEFAULT_QUEUE_FILTERS);
    const patchTableFilters = useCallback((patch: Partial<QueueFilters>) => setTableFilters((f) => ({ ...f, ...patch })), []);

    // Stats modal: summary and list of the prospects with their status
    const [showStatsModal, setShowStatsModal] = useState(false);
    // Mission brief (read panel) and « Nouveau brief » banner dismissed for this visit
    const [briefOpen, setBriefOpen] = useState(false);
    const [briefBannerHidden, setBriefBannerHidden] = useState(false);
    const setLayout = (next: "cockpit" | "table") => {
        setLayoutState(next);
        try {
            localStorage.setItem("sdr_calling_layout", next);
        } catch {
            /* remembered for this visit only */
        }
    };
    // The cockpit sizes the docked pane to fill everything right of the queue (globals.css).
    useEffect(() => {
        if (layout !== "cockpit") return;
        document.documentElement.dataset.sdrCockpit = "";
        return () => {
            delete document.documentElement.dataset.sdrCockpit;
        };
    }, [layout]);
    const { pace, loading: paceLoading } = useSdrPace();
    const { report: shellReport } = useSdrShell();
    const missionBrief = useMissionBrief(selectedMissionId);
    const openBrief = () => {
        setBriefOpen(true);
        missionBrief.markRead();
    };

    // Already Contacted confirmation modal
    const [alreadyContactedModalInfo, setAlreadyContactedModalInfo] = useState<AlreadyContactedInfo | null>(null);
    const [alreadyContactedDetailsTarget, setAlreadyContactedDetailsTarget] = useState<{ contactId?: string; companyId?: string } | null>(null);



    // Load filters + today-blocks
    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        // Speed: the queue does not wait for missions, lists and today's plan. It starts
        // at once on the mission and list used last time; once they arrive the choice is
        // checked below and only changes (and reloads) if that mission or list is gone.
        // The API applies the mission scope itself, so a stale choice only returns nothing.
        try {
            const lastMission = localStorage.getItem("sdr_selected_mission");
            const lastList = localStorage.getItem("sdr_selected_list");
            if (lastMission && lastList) {
                setSelectedMissionId((cur) => cur ?? lastMission);
                setSelectedListIdState((cur) => cur ?? lastList);
            }
        } catch {
            /* storage unavailable: the queue waits for the missions, as before */
        }
        const loadFilters = async () => {
            try {
                const [missionsRes, listsRes, todayRes] = await Promise.all([
                    fetch("/api/sdr/missions", { signal }),
                    fetch("/api/sdr/lists", { signal }),
                    fetch("/api/sdr/today-blocks", { signal }),
                ]);
                if (signal.aborted) return;
                const missionsJson = await missionsRes.json();
                const listsJson = await listsRes.json();
                const todayJson = await todayRes.json();
                if (signal.aborted) return;

                // One of the three failed: say so (with a retry) instead of « Aucune mission active ».
                const failed = !missionsJson.success || !listsJson.success || !todayJson.success;
                setFiltersError(failed);
                if (failed) showError("Missions et listes non chargées", "Vérifiez votre connexion, puis réessayez depuis l'écran d'appel.");
                if (todayJson.success) {
                    setTodayBlocksData(todayJson.data);
                }
                setTodayBlocksLoading(false);

                if (missionsJson.success) {
                    const allMissions: Mission[] = missionsJson.data;
                    setMissions(allMissions);

                    const saved = localStorage.getItem("sdr_selected_mission");
                    const allowedMissionIds = todayJson.success && todayJson.data
                        ? selectableMissionIdsOf(todayJson.data)
                        : new Set<string>();
                    const availableMissions = allMissions.filter((m: Mission) => allowedMissionIds.has(m.id));
                    const missionId = (saved && availableMissions.some((m: Mission) => m.id === saved))
                        ? saved
                        : availableMissions.length > 0
                            ? availableMissions[0].id
                            : null;
                    if (missionId) setSelectedMissionId(missionId);
                    if (listsJson.success && missionId) {
                        const listsForMission = (listsJson.data as ListItem[]).filter((l) => l.mission.id === missionId);
                        const savedList = typeof window !== "undefined" ? localStorage.getItem("sdr_selected_list") : null;
                        if (savedList && listsForMission.some((l) => l.id === savedList)) {
                            setSelectedListId(savedList);
                        } else if (listsForMission.length > 0) {
                            setSelectedListId(listsForMission[0].id);
                        }
                    }
                }
                if (listsJson.success) {
                    setLists(listsJson.data);
                }
            } catch (err) {
                if ((err as Error).name === "AbortError") return;
                console.error("Failed to load filters:", err);
                showError("Missions et listes non chargées", "Vérifiez votre connexion, puis réessayez depuis l'écran d'appel.");
                setFiltersError(true);
                setTodayBlocksLoading(false);
            }
        };
        loadFilters();
        return () => controller.abort();
    }, [showError, filtersAttempt, setSelectedListId]);

    useEffect(() => {
        // Until missions and today's plan have loaded there is nothing to check the
        // choice against (the early start above relies on this).
        if (todayBlocksLoading) return;
        // Nothing reliable to check against: keep the mission and list in use (the queue may still load).
        if (filtersError) return;
        const allowedMissionIds = todayBlocksData ? selectableMissionIdsOf(todayBlocksData) : null;

        const availableMissions = allowedMissionIds
            ? missions.filter((mission) => allowedMissionIds.has(mission.id))
            : missions;

        if (selectedMissionId && availableMissions.some((m) => m.id === selectedMissionId)) return;
        if (availableMissions.length === 0) {
            setSelectedMissionId(null);
            setSelectedListId(null);
            return;
        }

        const nextMissionId = availableMissions[0].id;
        setSelectedMissionId(nextMissionId);
        const firstList = lists.find((l) => l.mission.id === nextMissionId);
        setSelectedListId(firstList?.id ?? null);
    }, [todayBlocksLoading, filtersError, selectedMissionId, missions, todayBlocksData, lists, setSelectedListId]);

    const statusLabels = ACTION_RESULT_LABELS;

    const isCallbackResult = useCallback((code: string | null | undefined) => callStatus(code)?.triggersCallback === true, []);

    interface PhoneAttemptContext {
        lastAction?: {
            result: string;
            note?: string | null;
            createdAt: string;
            callbackDate?: string | null;
            scope?: "CONTACT" | "COMPANY" | null;
        } | null;
        lastActionBy?: { id: string; name: string | null } | null;
        targetName?: string;
        companyName?: string;
        contactId?: string;
        companyId?: string;
    }

    const isRecentlyContacted = useCallback((
        lastAction?: PhoneAttemptContext["lastAction"],
        lastActionBy?: PhoneAttemptContext["lastActionBy"]
    ) => {
        if (!lastAction) return false;

        // Scheduled callback assigned to current user for today is exempt
        const isMyScheduledCallbackToday =
            lastAction.result === "CALLBACK_REQUESTED" &&
            lastActionBy?.id === session?.user?.id &&
            lastAction.callbackDate &&
            new Date(lastAction.callbackDate).toDateString() === new Date().toDateString();

        if (isMyScheduledCallbackToday) return false;

        // Recent within 35 days OR has a note/comment
        const isRecent = !!lastAction.createdAt && (Date.now() - new Date(lastAction.createdAt).getTime() <= 35 * 24 * 60 * 60 * 1000);
        const hasComment = !!lastAction.note?.trim();
        return isRecent || hasComment;
    }, [session?.user?.id]);

    // In-app softphone when Twilio is set up for this user, tel: (Allo) otherwise.
    const { dial: softphoneDial, enabled: softphoneOn, call: softCall } = useSoftphone();

    // In-context help: the first-run guide (steps tick themselves) and the « ? » sheet.
    const guide = useAppelerGuide(session?.user?.id);
    if (softCall && !guide.state.called) guide.mark("called");
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    // Single-key hints are hidden while those shortcuts are off (Paramètres > Raccourcis clavier).
    const keysOn = useSingleKeyShortcuts();
    const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
    useQuestionMarkKey(openShortcuts, true);
    const placeCall = useCallback((phone: string, context?: Pick<PhoneAttemptContext, "contactId" | "companyId" | "targetName" | "companyName">) => {
        const handled = softphoneDial({
            phone,
            contactId: context?.contactId ?? null,
            companyId: context?.companyId ?? null,
            label: context?.targetName ?? null,
            sublabel: context?.companyName && context.companyName !== context.targetName ? context.companyName : null,
        });
        if (!handled) window.location.href = `tel:${phone}`;
    }, [softphoneDial]);

    const handlePhoneCallAttempt = useCallback((
        e: React.MouseEvent,
        phone: string,
        context?: PhoneAttemptContext
    ) => {
        e.preventDefault();
        e.stopPropagation();

        if (context?.lastAction && isRecentlyContacted(context.lastAction, context.lastActionBy)) {
            setAlreadyContactedDetailsTarget({
                contactId: context.contactId,
                companyId: context.companyId,
            });
            setAlreadyContactedModalInfo({
                phone,
                targetName: context.targetName,
                companyName: context.companyName,
                actionIntent: "CALL",
                lastAction: context.lastAction,
                lastActionBy: context.lastActionBy,
                currentUserId: session?.user?.id,
                statusLabel: statusLabels[context.lastAction.result] ?? context.lastAction.result,
            });
            return;
        }

        placeCall(phone, context);
    }, [isRecentlyContacted, session?.user?.id, statusLabels, placeCall]);

    const copyToClipboard = useCallback(async (
        value: string,
        context?: PhoneAttemptContext
    ) => {
        if (context?.lastAction && isRecentlyContacted(context.lastAction, context.lastActionBy)) {
            setAlreadyContactedDetailsTarget({
                contactId: context.contactId,
                companyId: context.companyId,
            });
            setAlreadyContactedModalInfo({
                phone: value,
                targetName: context.targetName,
                companyName: context.companyName,
                actionIntent: "COPY",
                lastAction: context.lastAction,
                lastActionBy: context.lastActionBy,
                currentUserId: session?.user?.id,
                statusLabel: statusLabels[context.lastAction.result] ?? context.lastAction.result,
            });
            return;
        }

        try {
            await navigator.clipboard.writeText(value);
            success("Copié", value);
        } catch {
            showError("Impossible de copier");
        }
    }, [isRecentlyContacted, session?.user?.id, statusLabels, success, showError]);

    const handleAlreadyContactedConfirm = useCallback(async () => {
        if (!alreadyContactedModalInfo) return;
        const { phone, actionIntent } = alreadyContactedModalInfo;
        setAlreadyContactedModalInfo(null);
        if (actionIntent === "CALL") {
            placeCall(phone, {
                contactId: alreadyContactedDetailsTarget?.contactId,
                companyId: alreadyContactedDetailsTarget?.companyId,
                targetName: alreadyContactedModalInfo.targetName,
                companyName: alreadyContactedModalInfo.companyName,
            });
        } else {
            try {
                await navigator.clipboard.writeText(phone);
                success("Copié", phone);
            } catch {
                showError("Impossible de copier");
            }
        }
    }, [alreadyContactedModalInfo, alreadyContactedDetailsTarget, placeCall, success, showError]);


    const selectableMissionIds = useMemo(
        () => (todayBlocksData ? selectableMissionIdsOf(todayBlocksData) : null),
        [todayBlocksData],
    );

    const selectableMissions = useMemo(() => {
        if (!selectableMissionIds) return missions;
        return missions.filter((mission) => selectableMissionIds.has(mission.id));
    }, [missions, selectableMissionIds]);

    const filteredLists = selectedMissionId
        ? lists.filter((l) => l.mission.id === selectedMissionId)
        : lists;

    // Table view: client-side filtered queue. Deferred so typing stays instant on large queues.
    const deferredTableFilters = useDeferredValue(tableFilters);
    const filteredQueueItems = useMemo(() => {
        const search = prepareSearch(deferredTableFilters.search);
        return queueItems.filter((row) => matchesQueueFilters(row, deferredTableFilters, search));
    }, [queueItems, deferredTableFilters]);
    // Changes when the filters change (not when a row updates) → table goes back to page 1.
    const tableFiltersKey = JSON.stringify(deferredTableFilters);

    const hasTableFiltersActive = hasAnyQueueFilter(tableFilters) || tableFilters.type !== "";
    // Toolbar reset keeps the Contacts/Sociétés choice; the empty-state reset shows everything.
    const resetTableFilters = () => setTableFilters((f) => ({ ...DEFAULT_QUEUE_FILTERS, type: f.type }));
    const clearTableFilters = () => setTableFilters({ ...DEFAULT_QUEUE_FILTERS, type: "" });

    // Why is the table empty? (so SDR/BD see a clear reason instead of a generic empty message)
    // `switchToType`: the other tab (Contacts / Sociétés) has rows — the empty state offers to open it.
    const emptyTableReason = useMemo((): { title: string; description: string; icon: typeof AlertCircle; switchToType?: { type: "contact" | "company"; count: number } } => {
        // Missions, lists or today's plan failed to load: the four checks below would read
        // that as « no mission » or « no list », so they are skipped (the screens show LoadError).
        if (!filtersError && missions.length === 0) {
            return {
                icon: AlertCircle,
                title: "Aucune mission active",
                description: "Vous n'êtes affecté à aucune mission en cours. Demandez à votre manager de vous en attribuer une.",
            };
        }
        if (!filtersError && selectableMissions.length === 0) {
            return {
                icon: AlertCircle,
                title: "Aucune mission planifiée aujourd'hui",
                description: "Vous ne pouvez travailler que sur les missions de votre planning du jour. Demandez à votre manager de vous ajouter un créneau.",
            };
        }
        if (!filtersError && !selectedMissionId) {
            return {
                icon: AlertCircle,
                title: "Sélectionnez une mission",
                description: "Choisissez une mission en haut de la page pour voir les prospects à appeler.",
            };
        }
        if (!filtersError && filteredLists.length === 0) {
            return {
                icon: AlertCircle,
                title: "Cette mission n'a pas de listes",
                description: "Aucune liste de prospects n'est encore rattachée à cette mission. Demandez à votre manager d'en ajouter une.",
            };
        }
        if (tableFilters.search.trim() && queueItems.length > 0 && filteredQueueItems.length === 0) {
            return {
                icon: AlertCircle,
                title: "Aucun résultat pour cette recherche",
                description: `Aucun contact ou société ne correspond à « ${tableFilters.search.trim()} ». Modifiez la recherche ou les filtres, ou videz le champ pour voir toute la file.`,
            };
        }
        // Only the Contacts / Sociétés tab hides everything: say why this tab is empty and point to the other one.
        if (!hasAnyQueueFilter(tableFilters) && tableFilters.type !== "" && queueItems.length > 0 && filteredQueueItems.length === 0) {
            const onContacts = tableFilters.type === "contact";
            const otherCount = queueItems.filter((r) => (onContacts ? !r.contactId : !!r.contactId)).length;
            const pause = pausedSentence(queuePaused, onContacts ? "contact" : "company");
            const otherTab = onContacts
                ? `${otherCount} société${otherCount > 1 ? "s" : ""} sans contact ${otherCount > 1 ? "sont disponibles" : "est disponible"} dans l'onglet Sociétés.`
                : `${otherCount} contact${otherCount > 1 ? "s sont disponibles" : " est disponible"} dans l'onglet Contacts.`;
            return {
                icon: onContacts ? Clock : Building2,
                title: onContacts ? "Aucun contact à appeler pour le moment" : "Aucune société à appeler pour le moment",
                description: [pause ?? (onContacts ? "Il ne reste aucun contact à appeler." : "Il ne reste aucune société à appeler."), otherTab].join(" "),
                switchToType: { type: onContacts ? "company" : "contact", count: otherCount },
            };
        }
        if (hasTableFiltersActive && queueItems.length > 0 && filteredQueueItems.length === 0) {
            return {
                icon: Filter,
                title: "Aucun contact ne correspond aux filtres",
                description: "Les filtres (priorité, téléphone, statut, canal ou type) excluent tous les contacts. Réinitialisez-les pour tout réafficher.",
            };
        }
        // Everything left was called in the last 24 h: not a data loss, it comes back by itself.
        if (queueItems.length === 0 && queuePaused && queuePaused.total > 0) {
            const parts = [pausedSentence(queuePaused, "contact"), pausedSentence(queuePaused, "company")].filter(Boolean);
            return {
                icon: Clock,
                title: "Tout est en pause 24 h",
                description: `Rien n'a disparu : toutes les lignes restantes ont déjà été appelées dans les dernières 24 h. ${parts.join(" ")} Les résultats finaux (RDV pris, refus, faux numéro…) ne reviennent pas. Actualisez la page pour voir les lignes revenues.`,
            };
        }
        if (filtersError && queueItems.length === 0) {
            return {
                icon: RefreshCw,
                title: "Missions et listes non chargées",
                description: "Vérifiez votre connexion, puis réessayez. Si cela continue, prévenez votre manager.",
            };
        }
        if (queueItems.length === 0) {
            return {
                icon: AlertCircle,
                title: "Personne à appeler pour l'instant",
                description: "Cette mission ou cette liste n'a plus de prospect avec un moyen de contact. Si cela vous semble anormal, prévenez votre manager.",
            };
        }
        return {
            icon: AlertCircle,
            title: "Aucun contact affiché",
            description: "Aucun contact ne correspond aux critères actuels. Réinitialisez les filtres ou la recherche.",
        };
    }, [filtersError, missions.length, selectableMissions.length, selectedMissionId, filteredLists.length, tableFilters, hasTableFiltersActive, queueItems, filteredQueueItems.length, queuePaused]);

    // A full phone number that matches nothing in the queue: ask the CRM whether the
    // prospect exists elsewhere (other mission, excluded, off-planning) and say so.
    const searchedDigits = tableFilters.search.replace(/\D/g, "");
    const { data: notInQueueHits = [] } = useQuery({
        queryKey: ["sdr-not-in-queue", searchedDigits],
        queryFn: async () => {
            const res = await fetch(`/api/sdr/action-queue/lookup?phone=${encodeURIComponent(searchedDigits)}`);
            const json = await res.json();
            return (json.success ? json.data?.hits : []) as Array<{ message: string }>;
        },
        enabled: emptyTableReason.title === "Aucun résultat pour cette recherche" && searchedDigits.length >= 9,
        staleTime: 60_000,
    });
    // The queue holds at most a page of rows: the same words or number are also
    // looked up in every list of the mission, so a prospect outside the loaded
    // rows (or paused) can still be found and opened.
    const missionSearch = deferredTableFilters.search.trim();
    const { data: missionHits = [] } = useQuery({
        queryKey: ["sdr-mission-search", selectedMissionId, missionSearch],
        queryFn: async () => {
            const qs = new URLSearchParams({ q: missionSearch, missionId: selectedMissionId ?? "", limit: "12" });
            const res = await fetch(`/api/search/prospects?${qs}`);
            const json = await res.json();
            return (json.success ? json.data?.hits : []) as ProspectHit[];
        },
        enabled: !!selectedMissionId && missionSearch.length >= 2,
        staleTime: 30_000,
    });
    const outOfQueueHits = useMemo(() => {
        const shown = new Set(filteredQueueItems.map((r) => r.contactId ?? r.companyId));
        return missionHits.filter((h) => !shown.has(h.contactId ?? h.companyId));
    }, [missionHits, filteredQueueItems]);
    const emptyTableDescription = notInQueueHits.length > 0
        ? `${emptyTableReason.description} ${notInQueueHits.map((hit) => hit.message).join(" ")}`
        : emptyTableReason.description;


    const queueRowKey = (row: QueueItem) => row.contactId ?? row.companyId;

    // Recently updated row keys (highlight in table after status update in drawer)
    const [recentlyUpdatedRowKeys, setRecentlyUpdatedRowKeys] = useState<Set<string>>(new Set());
    const recentlyUpdatedTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    useEffect(() => () => {
        if (recentlyUpdatedTimeoutRef.current) clearTimeout(recentlyUpdatedTimeoutRef.current);
    }, []);

    // Reload the queue. One save fires several of these (recorded, next, pane closed): they are
    // grouped into a single request, because each one downloads the whole list. Every cached
    // queue is marked stale, since a result saved here also changes the mission's other lists.
    const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const refreshQueue = useCallback(() => {
        if (refreshTimer.current) clearTimeout(refreshTimer.current);
        refreshTimer.current = setTimeout(() => {
            refreshTimer.current = null;
            queryClient.invalidateQueries({ queryKey: SDR_ACTION_QUEUES_KEY });
        }, 150);
    }, [queryClient]);
    useEffect(() => () => {
        // Leaving within those 150 ms: the next visit must not show the old queue.
        if (!refreshTimer.current) return;
        clearTimeout(refreshTimer.current);
        refreshTimer.current = null;
        queryClient.invalidateQueries({ queryKey: SDR_ACTION_QUEUES_KEY, refetchType: "none" });
    }, [queryClient]);

    const handleSyncCalls = useCallback(async () => {
        if (isSyncingCalls) return;
        setIsSyncingCalls(true);
        setSyncResult(null);
        try {
            const res = await fetch('/api/sdr/calls/sync', { method: 'POST' });
            const json = await res.json();
            if (json.success) {
                const { enriched, total } = json.data;
                setSyncResult({ enriched, total });
                if (enriched > 0) {
                    success("Appels synchronisés", `${enriched} appel${enriched > 1 ? 's' : ''} enrichi${enriched > 1 ? 's' : ''} (résumé, transcription, audio).`);
                } else if (total === 0) {
                    success("Déjà à jour", "Aucun appel récent à synchroniser.");
                } else {
                    success("Synchronisation terminée", `${total} appel${total > 1 ? 's' : ''} analysé${total > 1 ? 's' : ''}, aucune correspondance Allo trouvée.`);
                }
                refreshQueue();
            } else {
                showError("Appels Allo non récupérés", json.error ?? "Allo n'a pas répondu. Réessayez dans quelques minutes.");
            }
        } catch {
            showError("Appels Allo non récupérés", "Vérifiez votre connexion, puis réessayez.");
        } finally {
            setIsSyncingCalls(false);
        }
    }, [isSyncingCalls, refreshQueue, success, showError]);


    // Unified drawer state (table view)
    const [unifiedDrawerOpen, setUnifiedDrawerOpen] = useState(false);
    const [unifiedDrawerContactId, setUnifiedDrawerContactId] = useState<string | null>(null);
    const [unifiedDrawerCompanyId, setUnifiedDrawerCompanyId] = useState<string | null>(null);
    const [unifiedDrawerMissionId, setUnifiedDrawerMissionId] = useState<string | undefined>();
    const [unifiedDrawerMissionName, setUnifiedDrawerMissionName] = useState<string | undefined>();
    const { data: clientBookingData } = useQuery({
        queryKey: sdrClientBookingKey(unifiedDrawerOpen && unifiedDrawerMissionId ? unifiedDrawerMissionId : null),
        queryFn: async () => {
            const res = await fetch(`/api/missions/${unifiedDrawerMissionId}/client-booking`);
            const json = await res.json();
            if (!json.success) {
                return {
                    bookingUrl: "",
                    interlocuteurs: [] as NonNullable<NextActionData["clientInterlocuteurs"]>,
                };
            }
            return {
                bookingUrl: json.data?.bookingUrl ?? "",
                interlocuteurs: Array.isArray(json.data?.interlocuteurs) ? json.data.interlocuteurs : [],
            };
        },
        enabled: !!unifiedDrawerMissionId && !!unifiedDrawerOpen,
    });
    const unifiedDrawerClientBookingUrl = clientBookingData?.bookingUrl ?? "";
    const unifiedDrawerInterlocuteurs = clientBookingData?.interlocuteurs ?? [];
    /** Row used to open the drawer (for email modal context when "Envoie mail" is selected in drawer) */
    const [drawerRow, setDrawerRow] = useState<QueueItem | null>(null);
    const prevUnifiedDrawerOpenRef = useRef(false);

    // When drawer closes, refresh queue so table shows updated/removed contacts (runs after state commit)
    useEffect(() => {
        const wasOpen = prevUnifiedDrawerOpenRef.current;
        prevUnifiedDrawerOpenRef.current = unifiedDrawerOpen;
        if (wasOpen && !unifiedDrawerOpen) {
            const id = setTimeout(() => refreshQueue(), 80);
            return () => clearTimeout(id);
        }
    }, [unifiedDrawerOpen, refreshQueue]);

    // The pane needs the room: fold the app sidebar while it is open.
    useEffect(() => {
        if (unifiedDrawerOpen) setCollapsed(true);
    }, [unifiedDrawerOpen, setCollapsed]);

    const openDrawerForRow = (row: QueueItem) => {
        guide.mark("opened");
        setDrawerRow(row);
        setUnifiedDrawerContactId(row.contactId || null);
        setUnifiedDrawerCompanyId(row.companyId);

        // Find mission ID from row
        const mission = missions.find(m => m.name === row.missionName);
        setUnifiedDrawerMissionId(mission?.id);
        setUnifiedDrawerMissionName(row.missionName);
        setUnifiedDrawerOpen(true);
    };

    // An absent prospect picked from "Les absents à traiter", whatever list or
    // mission is selected: it opens in the same drawer as a queue row.
    const openAbsentFromButton = (item: AbsentToTreat) => {
        openDrawerForRow({ ...item, lastAction: null, priority: "ABSENT_RDV" } as QueueItem);
        if (item.missionId) setUnifiedDrawerMissionId(item.missionId);
    };

    // A prospect picked in the search (global ⌘K or the queue's « Ailleurs dans la
    // mission »): its queue row when it has one, else a row built from the hit, so
    // any prospect of the mission's bases opens in the same pane.
    const openHit = (hit: ProspectHit) => {
        const key = hit.contactId ?? hit.companyId;
        const row = queueItems.find((r) => queueRowKey(r) === key);
        if (row) {
            openDrawerForRow(row);
            return;
        }
        openDrawerForRow({
            contactId: hit.contactId,
            companyId: hit.companyId,
            contact: hit.contactId
                ? {
                      id: hit.contactId,
                      firstName: hit.firstName ?? undefined,
                      lastName: hit.lastName ?? undefined,
                      title: hit.title ?? undefined,
                      email: hit.email ?? undefined,
                      phone: hit.phone ?? undefined,
                      linkedin: hit.linkedin ?? undefined,
                      status: "ACTIONABLE",
                  }
                : null,
            company: {
                id: hit.company.id,
                name: hit.company.name,
                industry: hit.company.industry ?? undefined,
                website: hit.company.website ?? undefined,
                country: hit.company.country ?? undefined,
                phone: hit.company.phone,
            },
            campaignId: "",
            channel: "CALL",
            missionName: hit.missionName,
            lastAction: null,
            priority: "SEARCH",
            _displayName: hit.name,
            _companyName: hit.companyName,
        });
        setUnifiedDrawerMissionId(hit.missionId);
    };
    const openHitRef = useRef(openHit);
    openHitRef.current = openHit;
    useEffect(() => {
        const pending = takePendingProspect();
        if (pending) openHitRef.current(pending);
        const onOpen = (event: Event) => {
            takePendingProspect();
            openHitRef.current((event as CustomEvent<ProspectHit>).detail);
        };
        window.addEventListener(OPEN_PROSPECT_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_PROSPECT_EVENT, onOpen);
    }, []);

    const closeUnifiedDrawer = () => {
        // Whatever was logged on an absent prospect may have cleared it.
        queryClient.invalidateQueries({ queryKey: ABSENTS_TO_TREAT_QUERY_KEY });
        setUnifiedDrawerOpen(false);
        setUnifiedBookingDialogOpen(false);
        setUnifiedAlloDialogOpen(false);
        setDrawerRow(null);
        setUnifiedDrawerContactId(null);
        setUnifiedDrawerCompanyId(null);
        setUnifiedDrawerMissionId(undefined);
        setUnifiedDrawerMissionName(undefined);
        // Closing the drawer by hand ends the automatic session.
        setAutoMode(false);
        setAutoCountdown(null);
    };

    // « Voir la fiche » from the already-contacted warning: open that prospect in the pane.
    const handleAlreadyContactedOpenDetails = () => {
        const target = alreadyContactedDetailsTarget;
        if (!target) return;
        const row = queueItems.find((r) => (target.contactId ? r.contactId === target.contactId : r.companyId === target.companyId && !r.contactId))
            ?? queueItems.find((r) => r.companyId === target.companyId);
        if (row) openDrawerForRow(row);
    };

    // ============================================
    // MODE AUTO (table view) — open the next row, call it after a visible
    // countdown, show the outcome (AI summary of the transcript) when the
    // call ends, move on once the SDR has saved a result.
    // ============================================
    const AUTO_DIAL_SECONDS = 3;
    const [autoMode, setAutoMode] = useState(false);
    const [autoCountdown, setAutoCountdown] = useState<number | null>(null);
    const [autoCallId, setAutoCallId] = useState<string | null>(null);
    // Row whose automatic call is used up (dialled or cancelled): only a new row re-arms it.
    const autoDialedFor = useRef<string | null>(null);

    const rowPhone = (row: QueueItem | null) => (row ? row.contact?.phone || row.company?.phone || null : null);
    const autoRowKey = drawerRow ? queueRowKey(drawerRow) : null;
    const autoPhone = rowPhone(drawerRow);
    const autoCallActive = isCallActive(softCall);
    const autoCallIsOurs = Boolean(softCall && drawerRow && matchesCallTarget(softCall.target, {
        companyId: drawerRow.companyId,
        contactId: drawerRow.contact?.phone ? drawerRow.contactId : null,
    }));
    useEffect(() => {
        if (autoMode && autoCallIsOurs && softCall?.callId) setAutoCallId(softCall.callId);
    }, [autoMode, autoCallIsOurs, softCall?.callId]);

    /** Opens the row after `fromKey` that has a number (or the first one). */
    const openAutoRow = (fromKey: string | null) => {
        if (autoCallActive) return;
        const list = filteredQueueItems;
        let idx = fromKey ? list.findIndex((r) => queueRowKey(r) === fromKey) + 1 : 0;
        while (idx < list.length && !rowPhone(list[idx])) idx++;
        autoDialedFor.current = null;
        setAutoCallId(null);
        if (idx <= 0 && fromKey) idx = list.length; // current row vanished from the list
        if (idx >= list.length) {
            setAutoMode(false);
            setAutoCountdown(null);
            closeUnifiedDrawer();
            success("Mode auto terminé", "Plus de prospect avec un numéro dans la liste affichée.");
            return;
        }
        openDrawerForRow(list[idx]);
    };

    const startAutoMode = () => {
        setAutoMode(true);
        if (drawerRow) {
            autoDialedFor.current = null;
            setAutoCallId(null);
        } else {
            openAutoRow(null);
        }
    };

    const stopAutoMode = () => {
        setAutoMode(false);
        setAutoCountdown(null);
    };

    const cancelAutoDial = () => {
        autoDialedFor.current = autoRowKey;
        setAutoCountdown(null);
    };

    const autoDial = () => {
        if (!drawerRow || !autoPhone || autoCallActive || !autoMode || !unifiedDrawerOpen) return;
        autoDialedFor.current = autoRowKey;
        setAutoCountdown(null);
        softphoneDial({
            phone: autoPhone,
            contactId: drawerRow.contact?.phone ? drawerRow.contactId : null,
            companyId: drawerRow.companyId,
            campaignId: drawerRow.campaignId,
            label: drawerRow._displayName ?? drawerRow.company?.name ?? null,
            sublabel: drawerRow.contactId ? drawerRow._companyName ?? drawerRow.company?.name ?? null : null,
            showOutcome: true,
        });
    };

    // Arm the countdown when an auto row is on screen and has not been called yet.
    useEffect(() => {
        if (!autoMode || !unifiedDrawerOpen || !autoPhone || !softphoneOn || autoCallActive || unifiedBookingDialogOpen) {
            setAutoCountdown(null);
            return;
        }
        if (autoDialedFor.current === autoRowKey) return;
        setAutoCountdown(AUTO_DIAL_SECONDS);
    }, [autoMode, unifiedDrawerOpen, autoPhone, softphoneOn, autoCallActive, unifiedBookingDialogOpen, autoRowKey]);

    useEffect(() => {
        if (autoCountdown === null) return;
        if (autoCountdown <= 0) {
            autoDial();
            return;
        }
        const t = setTimeout(() => setAutoCountdown((c) => (c === null ? null : c - 1)), 1000);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoCountdown]);

    useEffect(() => {
        if (!autoMode) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && autoCountdown !== null) {
                e.preventDefault();
                e.stopPropagation();
                cancelAutoDial();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoMode, autoCountdown, autoRowKey]);

    // Mode auto lives in the call Island: its status between calls, its actions on the outcome card.
    const autoName = drawerRow?._displayName ?? drawerRow?.company?.name ?? "ce prospect";
    // A call confirmed from the island's suggestion: the queue moves on like a
    // save from the pane (Mode auto: next row; otherwise the pane closes).
    useCallQualified((q) => {
        setActionsCompleted((c) => c + 1);
        refreshQueue();
        void queryClient.invalidateQueries({ queryKey: CALLBACKS_DUE_KEY });
        if (!unifiedDrawerOpen || q.companyId !== unifiedDrawerCompanyId) return;
        if (autoMode) openAutoRow(autoRowKey);
        else closeUnifiedDrawer();
    });

    useIslandExtra(
        autoMode && drawerRow
            ? (() => {
                  const stop: IslandAction = { label: "Arrêter", onClick: stopAutoMode };
                  const skip: IslandAction = { label: "Passer", onClick: () => openAutoRow(autoRowKey) };
                  if (autoCountdown !== null) {
                      return {
                          tag: "Auto",
                          text: `Appel de ${autoName} dans ${autoCountdown} s`,
                          countdown: { seconds: AUTO_DIAL_SECONDS, key: autoRowKey ?? "" },
                          actions: [{ label: "Annuler", onClick: cancelAutoDial }, skip, stop],
                      };
                  }
                  if (!autoPhone) return { tag: "Auto", text: `Pas de numéro pour ${autoName}`, actions: [skip, stop] };
                  // The result itself is proposed under the island (PostCallSuggestion): confirming it moves on.
                  if (autoCallId) {
                      return { tag: "Auto", text: "Confirmez le résultat proposé pour passer au suivant", actions: [skip, stop] };
                  }
                  return {
                      tag: "Auto",
                      text: `Prêt à appeler ${autoName}`,
                      actions: [{ label: "Appeler", onClick: autoDial, tone: "success" }, skip, stop],
                  };
              })()
            : null,
    );


    // Confirmed in a ConfirmModal (bulkConfirmOpen). Recorded without a call: no call
    // count, no daily goal (lib/actions/no-call).
    const handleBulkDisqualify = async () => {
        setBulkConfirmOpen(false);
        if (tableSelectedIds.size === 0) return;

        const keysToRemove = new Set(tableSelectedIds);
        const rowsToProcess = filteredQueueItems.filter((r) => keysToRemove.has(queueRowKey(r)));

        // Optimistic: remove from UI immediately (the reload below puts back any row the server refused)
        await queryClient.cancelQueries({ queryKey: queueQueryKey });
        queryClient.setQueryData<typeof queueData>(queueQueryKey, (prev) =>
            prev ? { ...prev, items: prev.items.filter((r) => !keysToRemove.has(queueRowKey(r))) } : prev);
        setTableSelectedIds(new Set());

        // Server: one request per batch, each row recorded with the same rules as a single action
        setIsBulkDisqualifying(true);
        let failCount = 0;
        for (let i = 0; i < rowsToProcess.length; i += BULK_ACTIONS_MAX) {
            const batch = rowsToProcess.slice(i, i + BULK_ACTIONS_MAX);
            try {
                const res = await fetch("/api/actions/bulk", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        actions: batch.map((row) => ({
                            contactId: row.contactId ?? undefined,
                            companyId: row.companyId,
                            campaignId: row.campaignId,
                            channel: row.channel,
                            result: "HORS_CIBLE" as const,
                            note: noCallNote("hors cible (sélection multiple)"),
                        })),
                    }),
                });
                const json = await res.json();
                failCount += json.success ? json.data.failed : batch.length;
            } catch {
                failCount += batch.length;
            }
        }
        setIsBulkDisqualifying(false);
        setActionsCompleted((c) => c + rowsToProcess.length - failCount);
        refreshQueue();

        const done = rowsToProcess.length - failCount;
        if (failCount > 0) {
            showError(
                "Classement « Hors cible » incomplet",
                `${failCount} prospect${failCount > 1 ? "s n'ont" : " n'a"} pas pu être classé${failCount > 1 ? "s" : ""} : ${failCount > 1 ? "ils sont revenus" : "il est revenu"} dans la liste. Réessayez, et prévenez votre manager si cela continue.`,
            );
        } else {
            success(`${done} prospect${done > 1 ? "s" : ""} marqué${done > 1 ? "s" : ""} « Hors cible »`);
        }
    };
    const bulkCount = tableSelectedIds.size;
    const bulkPlural = bulkCount > 1 ? "s" : "";

    // Any overlay open? Table keyboard navigation must not fire underneath.
    const overlayOpen = showStatsModal || unifiedDrawerOpen || briefOpen || bulkConfirmOpen || !!alreadyContactedModalInfo;

    // With the pane open, the number and the call button live in the pane:
    // the list keeps who, what happened last and what is due.
    const paneOpen = unifiedDrawerOpen;
    const queueColumns: Column<QueueItem>[] = [
        {
            key: "name",
            header: "Prospect",
            render: (_, row) => (
                <ProspectCell
                    firstName={row.contact?.firstName}
                    lastName={row.contact?.lastName}
                    companyName={row.company.name}
                    title={row.contact?.title}
                    isCompany={!row.contactId}
                    missingInfo={row.hasContactInfo === false}
                    absent={row.priority === "ABSENT_RDV"}
                />
            ),
        },
        ...(paneOpen
            ? []
            : [
                  {
                      key: "_phone",
                      header: "Téléphone",
                      width: "176px",
                      render: (_: unknown, row: QueueItem) => {
                          const phone = row._phone || row.contact?.phone || row.company?.phone;
                          const callContext = {
                              ...contactedWarningContext(row),
                              targetName: row._displayName,
                              companyName: row._companyName || row.company?.name,
                              contactId: row.contactId ?? undefined,
                              companyId: row.companyId,
                          };
                          return (
                              <PhoneCell
                                  phone={phone}
                                  isSwitchboard={!!row.contactId && !row.contact?.phone}
                                  alreadyCalled={row.sharedPhoneCall ? sharedPhoneLabel(row.sharedPhoneCall, session?.user?.id) : null}
                                  onCall={(e) => phone && handlePhoneCallAttempt(e, phone, callContext)}
                                  onCopy={() => phone && copyToClipboard(phone, callContext)}
                              />
                          );
                      },
                  } satisfies Column<QueueItem>,
              ]),
        {
            // One hint per row — what matters next: a missed meeting, a callback,
            // else how the last exchange ended, else « Jamais appelé ».
            key: "next",
            header: "Où en est-on",
            render: (_, row) => {
                const last = row.lastAction;
                const callbackAt = last && isCallbackResult(last.result) ? last.callbackDate ?? null : null;
                if (row.emailOpen || row.priority === "ABSENT_RDV" || callbackAt) {
                    return <NextStepCell absent={row.priority === "ABSENT_RDV"} callbackAt={callbackAt} emailOpen={row.emailOpen} />;
                }
                if (last) {
                    const byOther = row.lastActionBy?.id && row.lastActionBy.id !== session?.user?.id ? row.lastActionBy.name : null;
                    return (
                        <LastExchangeCell
                            result={last.result}
                            label={statusLabels[last.result] ?? last.result}
                            color={statusColor(last.result)}
                            at={last.createdAt}
                            note={last.note ?? null}
                            byOther={byOther ?? null}
                        />
                    );
                }
                return row.qualification ? (
                    <QualificationExplain q={row.qualification} compact />
                ) : (
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-3">
                        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                        Jamais appelé
                    </span>
                );
            },
        },
        {
            key: "_open",
            header: <span className="sr-only">Ouvrir</span>,
            width: "40px",
            render: () => <OpenCell label="Ouvrir le prospect" />,
        },
    ];

    const currentMission = missions.find((m) => m.id === selectedMissionId) ?? null;
    const changeMission = (id: string) => {
        setSelectedMissionId(id);
        localStorage.setItem("sdr_selected_mission", id);
        const firstList = lists.find((l) => l.mission.id === id);
        setSelectedListId(firstList?.id ?? null);
        setBriefBannerHidden(false);
    };

    // ── Queue position, row hints, keys ────────────────────────────────────────
    const activeIndex = drawerRow ? filteredQueueItems.findIndex((r) => queueRowKey(r) === queueRowKey(drawerRow)) : -1;
    const queueNav = {
        index: activeIndex,
        total: filteredQueueItems.length,
        onPrev: activeIndex > 0 ? () => openDrawerForRow(filteredQueueItems[activeIndex - 1]) : undefined,
        onNext:
            activeIndex >= 0 && activeIndex < filteredQueueItems.length - 1
                ? () => openDrawerForRow(filteredQueueItems[activeIndex + 1])
                : activeIndex < 0 && filteredQueueItems.length > 0
                  ? () => openDrawerForRow(filteredQueueItems[0])
                  : undefined,
    };

    // Speed: while the SDR is on one prospect, the next two load in the background,
    // so « Suivant » (J) opens on data already there. The open prospect goes first.
    const prefetchRowsRef = useRef(filteredQueueItems);
    prefetchRowsRef.current = filteredQueueItems;
    useEffect(() => {
        if (!unifiedDrawerOpen || activeIndex < 0) return;
        const t = window.setTimeout(() => {
            for (const row of prefetchRowsRef.current.slice(activeIndex + 1, activeIndex + 3)) {
                prefetchProspect(queryClient, { contactId: row.contactId || null, companyId: row.companyId });
            }
        }, 700);
        return () => window.clearTimeout(t);
    }, [unifiedDrawerOpen, activeIndex, queryClient]);
    // Nothing open yet: the pane's code and the first prospect load while the SDR reads
    // the queue, so the first click is as fast as the next ones.
    const firstRow = filteredQueueItems[0];
    const firstRowKey = firstRow ? queueRowKey(firstRow) : null;
    useEffect(() => {
        if (unifiedDrawerOpen) return;
        const run = () => {
            void import("@/components/drawers/UnifiedActionDrawer");
            const row = prefetchRowsRef.current[0];
            if (row) prefetchProspect(queryClient, { contactId: row.contactId || null, companyId: row.companyId });
        };
        const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
        if (w.requestIdleCallback) {
            const id = w.requestIdleCallback(run, { timeout: 2500 });
            return () => w.cancelIdleCallback?.(id);
        }
        const t = window.setTimeout(run, 1200);
        return () => window.clearTimeout(t);
    }, [unifiedDrawerOpen, firstRowKey, queryClient]);
    const prefetchRowByKey = (key: string) => {
        const row = filteredQueueItems.find((r) => queueRowKey(r) === key);
        if (row) prefetchProspect(queryClient, { contactId: row.contactId || null, companyId: row.companyId });
    };

    /** One short hint per row: a missed meeting, a callback, else the last result, else « Jamais appelé ». */
    const rowHint = (row: QueueItem): RowHint => {
        if (row.priority === "ABSENT_RDV") return { text: "Absent au RDV", tone: "danger" };
        if (row.emailOpen) return { text: `Mail ouvert ${openedAgo(row.emailOpen.openedAt) ?? ""}`.trim(), tone: "success" };
        const last = row.lastAction;
        if (last && isCallbackResult(last.result) && last.callbackDate) {
            const d = new Date(last.callbackDate);
            return { text: `Rappel ${callbackWhen(d)}`, tone: d.getTime() < Date.now() ? "danger" : "warning" };
        }
        if (last) return { text: `${shortLabel(statusLabels[last.result] ?? last.result)} ${relativeDay(last.createdAt)}`, tone: "neutral" };
        if (row.hasContactInfo === false) return { text: "Sans numéro", tone: "neutral" };
        return { text: "Jamais appelé", tone: "success" };
    };

    // Cockpit keys, outside text fields and dialogs: J / K next and previous, Entrée opens the next, B the brief.
    useEffect(() => {
        if (layout !== "cockpit") return;
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
            // Single keys turned off in Paramètres > Raccourcis clavier (WCAG 2.1.4).
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            const key = e.key.toLowerCase();
            if (key === "j" && queueNav.onNext) {
                e.preventDefault();
                queueNav.onNext();
            } else if (key === "k" && queueNav.onPrev) {
                e.preventDefault();
                queueNav.onPrev();
            } else if (key === "b" && selectedMissionId) {
                e.preventDefault();
                openBrief();
            } else if (e.key === "Enter" && !unifiedDrawerOpen && filteredQueueItems[0] && el?.tagName !== "BUTTON" && el?.tagName !== "A") {
                e.preventDefault();
                openDrawerForRow(filteredQueueItems[0]);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    // ── Shared pieces of both layouts ─────────────────────────────────────────
    const autoButton = (
        <button
            type="button"
            onClick={() => (autoMode ? stopAutoMode() : startAutoMode())}
            disabled={!softphoneOn || filteredQueueItems.length === 0}
            aria-pressed={autoMode}
            title={
                softphoneOn
                    ? "Ouvre chaque prospect de la liste et l'appelle automatiquement"
                    : "Disponible avec le téléphone intégré au CRM"
            }
            className={cn(
                HEADER_CONTROL,
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100",
                autoMode ? "bg-primary text-primary-fg hover:bg-primary-hover" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
        >
            {autoMode ? <Pause size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden /> : <Play size={16} strokeWidth={1.75} absoluteStrokeWidth className="translate-x-px" aria-hidden />}
            {autoMode ? "Arrêter l'auto" : "Mode auto"}
        </button>
    );
    const moreMenu = (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label="Plus d'actions"
                    title="Plus d'actions"
                    className={cn(HEADER_CONTROL, "w-9 justify-center ps-0 pe-0 bg-surface text-ink-3 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-2 data-[state=open]:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2")}
                >
                    {isSyncingCalls ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Ellipsis size={16} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />}
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onSelect={() => refreshQueue()}>
                    <RefreshCw /> Actualiser la liste
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShowStatsModal(true)}>
                    <BarChart2 /> Statistiques
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setLayout(layout === "cockpit" ? "table" : "cockpit")}>
                    {layout === "cockpit" ? <Rows3 /> : <PanelsLeftRight />}
                    {layout === "cockpit" ? "Vue tableau (sélection multiple)" : "Vue poste d'appel"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={openShortcuts}>
                    <Keyboard /> Raccourcis clavier
                    {keysOn && <span className="ml-auto pl-3 text-xs text-ink-3">?</span>}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={isSyncingCalls} onSelect={() => void handleSyncCalls()}>
                    <PhoneCall />
                    <span className="min-w-0 flex-1">
                        Récupérer les appels Allo
                        <span className="block text-xs text-ink-3">
                            {syncResult ? `${syncResult.enriched} mis à jour sur ${syncResult.total}` : "Résumés et transcriptions des dernières 24 h"}
                        </span>
                    </span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
    const paneEl = (
        <>
        {/* Unified Action Drawer — mount only when open to avoid heavy effects when closed */}
        {unifiedDrawerOpen && unifiedDrawerCompanyId && (
                <UnifiedActionDrawer
                    isOpen={unifiedDrawerOpen}
                    onClose={closeUnifiedDrawer}
                    // Beside the list, not over it: the next row stays visible and clickable.
                    docked
                    queueNav={queueNav}
                    script={
                        unifiedDrawerMissionId ? (
                            (vars) => <ScriptCompanionContent missionId={unifiedDrawerMissionId} campaignId={drawerRow?.campaignId ?? null} vars={vars} inPane />
                        ) : undefined
                    }
                    contactId={unifiedDrawerContactId}
                    companyId={unifiedDrawerCompanyId}
                    missionId={unifiedDrawerMissionId}
                    missionName={unifiedDrawerMissionName}
                    telephonyCallId={autoMode ? autoCallId : undefined}
                    enableGooglePhoneLookup
                    clientBookingUrl={unifiedDrawerClientBookingUrl || undefined}
                    clientInterlocuteurs={unifiedDrawerInterlocuteurs}
                    preferredInterlocuteurId={drawerRow?.preferredInterlocuteurId ?? null}
                    preferredInterlocuteurIds={drawerRow?.preferredInterlocuteurIds ?? null}
                    onBookingDialogOpenChange={setUnifiedBookingDialogOpen}
                    onAlloDialogOpenChange={setUnifiedAlloDialogOpen}
                    onContactSelect={(newContactId) => {
                        setUnifiedDrawerContactId(newContactId);
                    }}
                    onActionRecorded={() => {
                        guide.mark("saved");
                        const rowKey = unifiedDrawerContactId ?? unifiedDrawerCompanyId ?? "";
                        if (rowKey) {
                            setActionsCompleted((c) => c + 1);
                            // The saved prospect leaves the list at once; the reload below runs in the
                            // background and puts it back if the server still lists it.
                            void queryClient.cancelQueries({ queryKey: queueQueryKey });
                            queryClient.setQueryData<typeof queueData>(queueQueryKey, (prev) =>
                                prev ? { ...prev, items: prev.items.filter((r) => queueRowKey(r) !== rowKey) } : prev);
                        }
                        // Mode auto: the result is saved, next row (computed before the queue refreshes).
                        if (autoMode && !autoCallActive) openAutoRow(autoRowKey);
                        refreshQueue();
                        // Cockpit: the cards are off screen while a prospect is open, so they reload once, on return.
                        void queryClient.invalidateQueries({ queryKey: MY_STATS_KEY });
                        void queryClient.invalidateQueries({ queryKey: QUICK_ACCESS_KEY });
                        // The rail's Agenda badge: a callback set or done changes it.
                        void queryClient.invalidateQueries({ queryKey: CALLBACKS_DUE_KEY });
                    }}
                    onProspectAdded={refreshQueue}
                    onReopen={(companyId, contactId) => {
                        const row = queueItems.find((r) => r.companyId === companyId && (r.contactId ?? null) === contactId);
                        if (row) openDrawerForRow(row);
                        else {
                            setUnifiedDrawerCompanyId(companyId);
                            setUnifiedDrawerContactId(contactId);
                        }
                    }}
                    onOpenCompany={(companyId, contactId) => {
                        setUnifiedDrawerCompanyId(companyId);
                        setUnifiedDrawerContactId(contactId ?? null);
                    }}
                    onValidateAndNext={() => {
                        // Mode auto already moved on when the result was recorded.
                        if (autoMode) return;
                        if (!drawerRow) return;
                        const key = queueRowKey(drawerRow);
                        const idx = filteredQueueItems.findIndex((row) => queueRowKey(row) === key);
                        // The refresh and the counter are done by onActionRecorded, which always runs first.
                        if (idx >= 0 && idx < filteredQueueItems.length - 1) {
                            const nextRow = filteredQueueItems[idx + 1];
                            openDrawerForRow(nextRow);
                        } else {
                            closeUnifiedDrawer();
                        }
                    }}
                />
            )
        }
        </>
    );
    const overlaysEl = (
        <>
        {/* Stats modal: summary + list of contacts with status (click to open drawer) */}
        <Modal
            isOpen={showStatsModal}
            onClose={() => setShowStatsModal(false)}
            title="Statistiques"
            description={selectedMissionId ? (missions.find((m) => m.id === selectedMissionId)?.name ?? "") + (selectedListId ? `, ${filteredLists.find((l) => l.id === selectedListId)?.name ?? ""}` : "") : "Sélectionnez une mission"}
            size="xl"
        >
            <ActionStatsModalBody
                items={filteredQueueItems}
                loading={false}
                statusLabels={statusLabels}
                onRowClick={(row) => {
                    openDrawerForRow(row);
                    setShowStatsModal(false);
                }}
                priorityLabels={PRIORITY_LABELS}
                resultIconMap={RESULT_ICON_MAP}
                queueRowKey={queueRowKey}
            />
        </Modal>
        <BriefSheet
            open={briefOpen}
            onOpenChange={setBriefOpen}
            brief={missionBrief.brief}
            missionName={currentMission?.name ?? "Mission"}
        />

        {/* Number contacted recently: confirm before calling (or copying) it again */}
        <AlreadyContactedModal
            isOpen={!!alreadyContactedModalInfo}
            onClose={() => setAlreadyContactedModalInfo(null)}
            onConfirm={handleAlreadyContactedConfirm}
            onOpenDetails={handleAlreadyContactedOpenDetails}
            info={alreadyContactedModalInfo}
        />
        <AppelerShortcutsSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        <ConfirmModal
            isOpen={bulkConfirmOpen}
            onClose={() => setBulkConfirmOpen(false)}
            onConfirm={() => void handleBulkDisqualify()}
            title={`Marquer ${bulkCount} prospect${bulkPlural} hors cible ?`}
            message={`${bulkCount > 1 ? "Ils sortent" : "Il sort"} de la file et ne ${bulkCount > 1 ? "seront" : "sera"} plus ${bulkCount > 1 ? "proposés" : "proposé"} à l'appel. Ce classement est enregistré sans appel : il ne compte pas dans vos appels du jour.`}
            confirmText={`Marquer ${bulkCount} prospect${bulkPlural} hors cible`}
            variant="danger"
            isLoading={isBulkDisqualifying}
        />
        </>
    );

    // A reload failed but the last rows are still there: say they may be out of date.
    const staleQueueNotice = (className?: string) =>
        queueFetchError && queueItems.length > 0 ? (
            <div role="alert" className={cn("flex items-center justify-between gap-2 rounded-control bg-warning-soft px-3 py-2 text-[12px] text-warning-ink", className)}>
                <span className="min-w-0">La file n&apos;a pas pu être actualisée : les lignes affichées peuvent dater.</span>
                <button
                    type="button"
                    onClick={() => refreshQueue()}
                    disabled={queueFetching}
                    className="shrink-0 rounded-sm font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60"
                >
                    Réessayer
                </button>
            </div>
        ) : null;

    // ========== COCKPIT: queue on the left, the prospect at the centre ==========
    if (layout === "cockpit") {
        const nextRow = filteredQueueItems[0] ?? null;
        const paceLine = pace
            ? pace.goalReached
                ? "Objectif du jour atteint"
                : pace.status === "ON_TRACK"
                  ? pace.aheadBy > 0
                      ? `${pace.aheadBy} appel${pace.aheadBy > 1 ? "s" : ""} d'avance`
                      : "Dans le rythme"
                  : `En retard de ${pace.behindBy} appel${pace.behindBy > 1 ? "s" : ""}`
            : null;
        // A failed load is never « nobody to call »: the queue, or the missions and lists behind it.
        const queueLoadFailed = !!queueFetchError && queueItems.length === 0;
        const filtersLoadFailed = filtersError && !queueData;
        const loadErrorEl = (variant: "card" | "inline") =>
            queueLoadFailed ? (
                <LoadError variant={variant} what="la file d'appels" onRetry={refreshQueue} retrying={queueFetching} />
            ) : filtersLoadFailed ? (
                <LoadError variant={variant} what="vos missions et listes" onRetry={retryFilters} retrying={todayBlocksLoading} />
            ) : null;
        const emptyQueue = loadErrorEl("card") ?? (
            <div className="rounded-card border border-dashed border-line px-6 py-10 text-center">
                <p className="text-[14px] font-semibold text-ink text-balance">{emptyTableReason.title}</p>
                <p className="mx-auto mt-1 max-w-[48ch] text-[13px] text-ink-3 text-pretty">{emptyTableDescription}</p>
                <div className="mt-5 flex justify-center gap-2">
                    {emptyTableReason.switchToType ? (
                        <Button variant="primary" onClick={() => patchTableFilters({ type: emptyTableReason.switchToType!.type })}>
                            {emptyTableReason.switchToType.type === "company" ? "Voir les sociétés" : "Voir les contacts"} ({emptyTableReason.switchToType.count})
                        </Button>
                    ) : hasTableFiltersActive ? (
                        <Button variant="secondary" onClick={clearTableFilters} className="gap-2">
                            <RotateCcw className="size-4" /> Réinitialiser les filtres
                        </Button>
                    ) : selectedMissionId ? (
                        <Button variant="secondary" onClick={() => refreshQueue()} className="gap-2">
                            <RefreshCw className="size-4" /> Actualiser
                        </Button>
                    ) : null}
                </div>
            </div>
        );
        return (
            <div className="flex h-full min-h-0">
                <aside aria-label="File d'appels" className="relative flex w-[var(--cp-queue-w,420px)] shrink-0 flex-col border-r border-line-subtle bg-surface-2/60">
                    <QueueResizer />
                    <div className="space-y-2 p-3">
                        {shellReport?.due && !shellReport.submitted && <EndOfDayCard done={pace?.callsDone ?? null} onOpen={shellReport.open} />}
                        <MissionCard
                            picker={
                                filtersError && selectableMissions.length === 0 ? (
                                    <div className="flex items-center justify-between gap-2 px-1">
                                        <p className="min-w-0 text-[13px] font-semibold text-danger-ink" role="alert">
                                            Missions non chargées
                                        </p>
                                        <Button variant="secondary" size="sm" onClick={retryFilters} disabled={todayBlocksLoading}>
                                            Réessayer
                                        </Button>
                                    </div>
                                ) : selectableMissions.length > 0 ? (
                                    <ContextSelect
                                        label="Mission"
                                        value={selectedMissionId ?? ""}
                                        onChange={changeMission}
                                        options={selectableMissions.map((m) => ({ value: m.id, label: m.client?.name && m.client.name !== m.name ? `${m.name} (${m.client.name})` : m.name }))}
                                        className="w-full max-w-none"
                                    />
                                ) : (
                                    <p className="px-1 text-[13px] font-semibold text-ink">Aucune mission aujourd&apos;hui</p>
                                )
                            }
                            // Today's calls come from the pace API only: the session counter is « traités », elsewhere.
                            done={pace?.callsDone ?? null}
                            doneLoading={paceLoading}
                            goal={pace?.dayQuota ?? 0}
                            paceLine={paceLine}
                            paceTone={pace ? (pace.goalReached || pace.status === "ON_TRACK" ? "success" : pace.status === "LATE" ? "danger" : "warning") : "neutral"}
                            actions={
                                <>
                                    {selectedMissionId && <BriefButton iconOnly unread={missionBrief.unread} onClick={openBrief} />}
                                    <MyTasksButton iconOnly />
                                </>
                            }
                        />
                    </div>
                    <ActionQueueToolbar
                        compact
                        items={queueItems}
                        filteredCount={filteredQueueItems.length}
                        filters={tableFilters}
                        onChange={(patch) => {
                            patchTableFilters(patch);
                            if (patch.result === "UNTOUCHED") refreshQueue();
                        }}
                        onReset={resetTableFilters}
                        lists={filteredLists}
                        listId={selectedListId}
                        onListChange={setSelectedListId}
                        statusLabels={statusLabels}
                        priorityLabels={PRIORITY_LABELS}
                        channelLabels={CHANNEL_LABELS}
                    />
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-2">
                        {staleQueueNotice("mx-3 mb-2")}
                        <QueueList
                            rows={filteredQueueItems.map((r) => ({
                                key: queueRowKey(r),
                                name: r._displayName ?? r.company.name,
                                company: r.contactId ? r._companyName ?? r.company.name : companyRowMeta(r.company),
                                hint: rowHint(r),
                            }))}
                            activeKey={unifiedDrawerOpen && drawerRow ? queueRowKey(drawerRow) : null}
                            onOpen={(key) => {
                                const row = filteredQueueItems.find((r) => queueRowKey(r) === key);
                                if (row) openDrawerForRow(row);
                            }}
                            onIntent={prefetchRowByKey}
                            loading={queueInitialLoading || (todayBlocksLoading && !queueData)}
                            empty={
                                outOfQueueHits.length > 0
                                    ? null
                                    : loadErrorEl("inline") ?? <div className="px-3 py-6 text-center text-[13px] text-ink-3">{emptyTableReason.title}</div>
                            }
                        />
                        {outOfQueueHits.length > 0 && (
                            <section aria-labelledby="hors-file-titre" className="pb-2">
                                <h3 id="hors-file-titre" className="flex items-baseline gap-1.5 px-4 pb-1 pt-2 text-[12px] font-medium text-ink-3">
                                    Ailleurs dans la mission
                                    <span className="tabular-nums">{outOfQueueHits.length}</span>
                                </h3>
                                <QueueList
                                    label={`Prospects hors de la file, ${outOfQueueHits.length}`}
                                    rows={outOfQueueHits.map((h) => ({
                                        key: `${h.companyId}:${h.contactId ?? "co"}`,
                                        name: h.name,
                                        company: h.contactId ? h.companyName : null,
                                        hint: { text: h.matchedOn === "secondary" ? "Numéro secondaire" : h.listName, tone: "neutral" as const },
                                    }))}
                                    activeKey={unifiedDrawerOpen && drawerRow ? `${drawerRow.companyId}:${drawerRow.contactId ?? "co"}` : null}
                                    onOpen={(key) => {
                                        const hit = outOfQueueHits.find((h) => `${h.companyId}:${h.contactId ?? "co"}` === key);
                                        if (hit) openHit(hit);
                                    }}
                                />
                            </section>
                        )}
                    </div>
                    {/* One line at any width: the count already sits in the « Toutes » chip. */}
                    <footer className="flex items-center gap-1.5 border-t border-line-subtle px-3 py-2">
                        {autoButton}
                        <AbsentsToTreatButton onOpen={openAbsentFromButton} hideWhenEmpty compact />
                        <span className="ms-auto" />
                        {moreMenu}
                    </footer>
                </aside>

                <section aria-label="Prospect" className="relative min-w-0 flex-1">
                    {/* The empty stage carries the visible h1 (« Bonjour »); with a prospect open the screen keeps one. */}
                    {unifiedDrawerOpen && <h1 className="sr-only">Poste d&apos;appel</h1>}
                    {!unifiedDrawerOpen && (
                        <div className="flex h-full flex-col">
                            {missionBrief.unread && !briefBannerHidden && currentMission && (
                                <div className="mx-auto w-full max-w-[560px] px-8 pt-8">
                                    <BriefBanner
                                        missionName={currentMission.name}
                                        updatedLabel={briefUpdatedLabel(missionBrief.brief?.updatedAt ?? null, missionBrief.brief?.updatedBy ?? null)}
                                        onOpen={openBrief}
                                        onDismiss={() => setBriefBannerHidden(true)}
                                    />
                                </div>
                            )}
                            <div className="min-h-0 flex-1">
                                <EmptyStage
                                    next={nextRow ? { name: nextRow._displayName ?? nextRow.company.name, company: nextRow.contactId ? nextRow._companyName ?? nextRow.company.name : null, hint: rowHint(nextRow), onOpen: () => openDrawerForRow(nextRow) } : null}
                                    firstName={session?.user?.name?.trim().split(/\s+/)[0]}
                                    remaining={filteredQueueItems.length}
                                    treated={actionsCompleted}
                                    loading={queueInitialLoading || (todayBlocksLoading && !queueData)}
                                    quickAccess={<QuickAccess />}
                                    canAuto={softphoneOn && filteredQueueItems.length > 0}
                                    onAuto={startAutoMode}
                                    empty={emptyQueue}
                                />
                            </div>
                        </div>
                    )}
                </section>

                {paneEl}
                {overlaysEl}
                {/* Says which prospect is on screen after a move (J / K, save and next). Always mounted. */}
                <p role="status" className="sr-only">
                    {unifiedDrawerOpen && drawerRow
                        ? `${drawerRow._displayName ?? drawerRow.company.name}${drawerRow.contactId ? `, ${drawerRow._companyName ?? drawerRow.company.name}` : ""}, ${activeIndex + 1} sur ${filteredQueueItems.length}`
                        : ""}
                </p>
            </div>
        );
    }

    // ========== TABLE VIEW (multi-select, every column) ==========
    return (
        // The SDR shell gives /sdr/action a full-height frame: this view scrolls and pads itself.
        <div className="h-full space-y-3 overflow-y-auto overscroll-contain px-5 py-5 lg:px-6">
            {/* Header — where I am (mission) and what I need around the list: brief, tasks, auto mode */}
            <header className="flex flex-wrap items-center gap-x-4 gap-y-3 pb-1">
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">Appeler</h1>
                {selectableMissions.length > 0 && (
                    <ContextSelect
                        label="Mission"
                        value={selectedMissionId ?? ""}
                        onChange={changeMission}
                        options={selectableMissions.map((m) => ({ value: m.id, label: m.client?.name && m.client.name !== m.name ? `${m.name} (${m.client.name})` : m.name }))}
                        className="max-w-[340px]"
                    />
                )}
                {actionsCompleted > 0 && (
                    <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-success-soft px-2.5 text-[13px] text-success-ink tabular-nums" title="Prospects traités depuis l'ouverture de la page">
                        <span className="font-semibold">{actionsCompleted}</span> traité{actionsCompleted > 1 ? "s" : ""}
                    </span>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {selectedMissionId && <BriefButton unread={missionBrief.unread} onClick={openBrief} />}
                    <MyTasksButton />
                    {autoButton}
                    {moreMenu}
                </div>
            </header>
            <QuickAccessBar />

            {missionBrief.unread && !briefBannerHidden && currentMission && (
                <BriefBanner
                    missionName={currentMission.name}
                    updatedLabel={briefUpdatedLabel(missionBrief.brief?.updatedAt ?? null, missionBrief.brief?.updatedBy ?? null)}
                    onOpen={openBrief}
                    onDismiss={() => setBriefBannerHidden(true)}
                />
            )}

            <ActionQueueToolbar
                items={queueItems}
                filteredCount={filteredQueueItems.length}
                filters={tableFilters}
                onChange={(patch) => {
                    patchTableFilters(patch);
                    // Recheck team history when activating the strict filter,
                    // including queues cached before this field was introduced.
                    if (patch.result === "UNTOUCHED") refreshQueue();
                }}
                onReset={resetTableFilters}
                lists={filteredLists}
                listId={selectedListId}
                onListChange={setSelectedListId}
                statusLabels={statusLabels}
                priorityLabels={PRIORITY_LABELS}
                channelLabels={CHANNEL_LABELS}
                trailing={<AbsentsToTreatButton onOpen={openAbsentFromButton} hideWhenEmpty />}
            />

            {guide.visible && <AppelerGuide state={guide.state} onHide={guide.hide} onShortcuts={openShortcuts} />}
            {/* Bulk delete bar */}
            {tableSelectedIds.size > 0 && (
                <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface-2 px-3 py-2">
                    <span className="text-[13px] font-medium text-ink-2 tabular-nums">
                        {tableSelectedIds.size} prospect{tableSelectedIds.size > 1 ? "s" : ""} sélectionné{tableSelectedIds.size > 1 ? "s" : ""}
                    </span>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setTableSelectedIds(new Set())}
                            disabled={isBulkDisqualifying}
                        >
                            Annuler
                        </Button>
                        <Button
                            variant="danger"
                            size="sm"
                            onClick={() => setBulkConfirmOpen(true)}
                            disabled={isBulkDisqualifying}
                            className="gap-2"
                        >
                            {isBulkDisqualifying ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Trash2 className="w-4 h-4" />
                            )}
                            Marquer « Hors cible »
                        </Button>
                    </div>
                </div>
            )}

            {staleQueueNotice()}
            {/* Data Table */}
            <div className="overflow-hidden rounded-xl border border-line bg-surface">
                {queueInitialLoading || todayBlocksLoading ? (
                    <TableSkeleton columns={5} rows={12} />
                ) : queueFetchError && queueItems.length === 0 ? (
                    <LoadError variant="inline" what="la file d'appels" onRetry={refreshQueue} retrying={queueFetching} />
                ) : filtersError && !queueData ? (
                    <LoadError variant="inline" what="vos missions et listes" onRetry={retryFilters} retrying={todayBlocksLoading} />
                ) : filteredQueueItems.length === 0 ? (
                    <EmptyState
                        icon={emptyTableReason.icon}
                        title={emptyTableReason.title}
                        description={emptyTableDescription}
                        action={
                            emptyTableReason.switchToType ? (
                                <Button variant="primary" onClick={() => patchTableFilters({ type: emptyTableReason.switchToType!.type })} className="gap-2">
                                    {emptyTableReason.switchToType.type === "company" ? <Building2 className="w-4 h-4" /> : <User className="w-4 h-4" />}
                                    {emptyTableReason.switchToType.type === "company" ? "Voir les sociétés" : "Voir les contacts"} ({emptyTableReason.switchToType.count})
                                </Button>
                            ) : hasTableFiltersActive ? (
                                <Button variant="secondary" onClick={clearTableFilters} className="gap-2">
                                    <RotateCcw className="w-4 h-4" />
                                    Réinitialiser les filtres
                                </Button>
                            ) : selectedMissionId ? (
                                <Button variant="secondary" onClick={() => refreshQueue()} className="gap-2">
                                    <RefreshCw className="w-4 h-4" />
                                    Actualiser
                                </Button>
                            ) : undefined
                        }
                        className="rounded-2xl border-0"
                    />
                ) : (
                    <DataTable
                        data={filteredQueueItems}
                        className="min-w-0 max-w-full overflow-hidden [&_table]:min-w-[640px]"
                        columns={queueColumns}
                        keyField={(row) => queueRowKey(row)}
                        resetPageKey={tableFiltersKey}
                        density="normal"
                        layout="fixed"
                        pagination
                        pageSize={25}
                        emptyMessage="Aucun prospect à appeler. Changez de mission ou de liste."
                        onRowClick={openDrawerForRow}
                        activeRowKey={paneOpen && drawerRow ? queueRowKey(drawerRow) : null}
                        keyboardNav={!overlayOpen}
                        selectable
                        selectedIds={tableSelectedIds}
                        onSelectionChange={(ids) => setTableSelectedIds(new Set(ids))}
                        getRowClassName={(row) => {
                            // One quiet bar on the left, never a wash over the whole row.
                            if (recentlyUpdatedRowKeys.has(queueRowKey(row))) {
                                return "animate-fade-in bg-success-soft/50 [&>td:first-child]:shadow-[inset_2px_0_0_var(--color-success)]";
                            }
                            if (row.priority === "ABSENT_RDV") {
                                return "[&>td:first-child]:shadow-[inset_2px_0_0_var(--color-danger)]";
                            }
                            if (row.priority === "EMAIL_OPENED") {
                                return "[&>td:first-child]:shadow-[inset_2px_0_0_var(--color-success)]";
                            }
                            return "";
                        }}
                    />
                )}
            </div>

            {paneEl}
            {overlaysEl}
        </div>
    );
}

/** Second line of a company row in the queue: what it does and where, so 93 rows do not all read « Appel au standard ». */
function companyRowMeta(company: { industry?: string | null; country?: string | null }): string {
    return [company.industry?.trim(), company.country?.trim()].filter(Boolean).join(", ") || "Appel au standard";
}
