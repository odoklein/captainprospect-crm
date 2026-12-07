"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { Card, Badge, Button, Modal, ModalFooter, Select, DataTable, useToast, TableSkeleton, CardSkeleton, EmptyState, DateTimePicker } from "@/components/ui";
import type { Column } from "@/components/ui/DataTable";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);
import {
    Clock,
    Phone,
    Building2,
    ArrowRight,
    Loader2,
    CheckCircle2,
    CalendarClock,
    Filter,
    Calendar,
    Mail,
    ThumbsUp,
    XCircle,
    AlertTriangle,
    PhoneCall,
    User,
    LayoutGrid,
    LayoutList,
    ArrowUpDown,
    TimerReset,
    RefreshCw,
    BellRing,
    History,
    MessageSquare,
    SkipForward,
    Eye,
    PhoneOff,
    BarChart2,
} from "@/components/icons";
import Link from "next/link";
import { formatCallbackDateTime } from "@/lib/utils/parseDateFromNote";
import { ACTION_RESULT_LABELS, type ActionResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CallbacksBoard, type BoardCallback } from "@/components/sdr/agenda/CallbacksBoard";
import { useTelLinkHandler, type DialTarget } from "@/components/telephony/SoftphoneProvider";

function callbackDialTarget(cb: Callback): DialTarget {
    const name = [cb.contact?.firstName, cb.contact?.lastName].filter(Boolean).join(" ").trim();
    const companyName = cb.contact?.company.name || cb.company?.name || null;
    return {
        phone: (cb.contact?.phone || cb.company?.phone) ?? "",
        contactId: cb.contact?.id ?? null,
        companyId: cb.contact?.company.id ?? cb.company?.id ?? null,
        campaignId: cb.campaignId,
        label: name || companyName,
        sublabel: name ? companyName : null,
    };
}

// ============================================
// TYPES
// ============================================

interface Mission {
    id: string;
    name: string;
    client?: { name: string };
}

interface ListItem {
    id: string;
    name: string;
    mission: { id: string; name: string };
}

interface Callback {
    id: string;
    campaignId: string;
    channel: string;
    createdAt: string;
    callbackDate?: string | null;
    note?: string;
    contact: {
        id: string;
        firstName: string | null;
        lastName: string | null;
        title: string | null;
        phone: string | null;
        email: string | null;
        company: {
            id: string;
            name: string;
        };
    } | null;
    company?: {
        id: string;
        name: string;
        phone: string | null;
    };
    mission: {
        id: string;
        name: string;
        client: {
            name: string;
        };
    } | null;
    sdr?: { id: string; name: string | null };
    /** Stored result of the callback action (CALLBACK_REQUESTED, RELANCE, RAPPEL…). */
    result?: string;
    /** Author no longer works this mission: anyone on the mission may take it. */
    orphan?: boolean;
}

type SortKey = "urgency" | "date" | "name" | "mission";
type SortDir = "asc" | "desc";

// ============================================
// HELPERS
// ============================================

/** "YYYY-MM-DDTHH:mm" in the browser's local time (what the date-time picker reads). */
function toLocalInputValue(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Next Monday–Friday at 09:00 local time. */
function nextWorkingDayAt9(): Date {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d;
}

function getUrgencyLevel(cb: Callback): { level: "overdue" | "due_now" | "upcoming" | "future"; label: string; color: string; sortPriority: number } {
    if (!cb.callbackDate) return { level: "upcoming", label: "Non planifié", color: "bg-slate-100 text-slate-600 border-slate-200", sortPriority: 3 };

    const now = new Date();
    const callbackTime = new Date(cb.callbackDate);
    const diffMs = callbackTime.getTime() - now.getTime();
    const diffMins = diffMs / (1000 * 60);
    const diffHours = diffMs / (1000 * 60 * 60);

    if (diffMs < 0) {
        const overdueHours = Math.abs(diffHours);
        if (overdueHours > 24) return { level: "overdue", label: `En retard (${Math.floor(overdueHours / 24)}j)`, color: "bg-red-100 text-red-800 border-red-300", sortPriority: 0 };
        return { level: "overdue", label: `En retard (${Math.floor(overdueHours)}h)`, color: "bg-red-100 text-red-700 border-red-300", sortPriority: 0 };
    }
    if (diffMins <= 30) return { level: "due_now", label: "Maintenant", color: "bg-amber-100 text-amber-800 border-amber-300", sortPriority: 1 };
    if (diffHours <= 2) return { level: "due_now", label: `Dans ${Math.floor(diffMins)}min`, color: "bg-amber-50 text-amber-700 border-amber-200", sortPriority: 1 };
    if (diffHours <= 24) return { level: "upcoming", label: `Aujourd'hui`, color: "bg-blue-50 text-blue-700 border-blue-200", sortPriority: 2 };
    return { level: "future", label: `${Math.floor(diffHours / 24)}j`, color: "bg-slate-50 text-slate-600 border-slate-200", sortPriority: 3 };
}

function CallbacksStatsModalBody({
    callbacks,
    getUrgencyLevel: getUrgency,
    formatCallbackDateTime,
    onRowClick,
}: {
    callbacks: Callback[];
    getUrgencyLevel: (cb: Callback) => { level: string; label: string; color: string };
    formatCallbackDateTime: (date: string) => string;
    onRowClick: (cb: Callback) => void;
}) {
    const byUrgency = useMemo(() => {
        const map: Record<string, number> = { overdue: 0, due_now: 0, upcoming: 0, future: 0 };
        callbacks.forEach((cb) => {
            const u = getUrgency(cb);
            map[u.level] = (map[u.level] ?? 0) + 1;
        });
        return map;
    }, [callbacks, getUrgency]);
    const byMission = useMemo(() => {
        const map: Record<string, number> = {};
        callbacks.forEach((cb) => {
            const name = cb.mission?.name ?? "Sans mission";
            map[name] = (map[name] ?? 0) + 1;
        });
        return map;
    }, [callbacks]);

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Total</p>
                    <p className="text-xl font-bold text-slate-900">{callbacks.length}</p>
                </div>
                <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                    <p className="text-xs font-medium text-red-700 uppercase tracking-wider">En retard</p>
                    <p className="text-xl font-bold text-red-800">{byUrgency.overdue ?? 0}</p>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                    <p className="text-xs font-medium text-amber-700 uppercase tracking-wider">Imminent</p>
                    <p className="text-xl font-bold text-amber-800">{byUrgency.due_now ?? 0}</p>
                </div>
                <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                    <p className="text-xs font-medium text-blue-700 uppercase tracking-wider">À venir</p>
                    <p className="text-xl font-bold text-blue-800">{(byUrgency.upcoming ?? 0) + (byUrgency.future ?? 0)}</p>
                </div>
            </div>
            <div>
                <h4 className="text-sm font-semibold text-slate-700 mb-2">Par mission</h4>
                <div className="flex flex-wrap gap-2">
                    {Object.entries(byMission).map(([name, count]) => (
                        <Badge key={name} className="bg-slate-100 text-slate-700 border-slate-200">{name}: {count}</Badge>
                    ))}
                </div>
            </div>
            <div>
                <h4 className="text-sm font-semibold text-slate-700 mb-2">Tous les rappels</h4>
                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[320px] overflow-y-auto">
                    {callbacks.length === 0 ? (
                        <p className="text-center py-8 text-slate-500 text-sm">Aucun rappel.</p>
                    ) : (
                        <table className="bui-table w-full text-sm">
                            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                                <tr>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Contact / Société</th>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Urgence</th>
                                    <th className="text-left py-2.5 px-3 font-medium text-slate-600">Date</th>
                                </tr>
                            </thead>
                            <tbody>
                                {callbacks.map((cb) => {
                                    const name = cb.contact
                                        ? `${cb.contact.firstName ?? ""} ${cb.contact.lastName ?? ""}`.trim() || "Contact"
                                        : cb.company?.name ?? "Société";
                                    const company = cb.contact?.company?.name ?? cb.company?.name ?? "—";
                                    const urgency = getUrgency(cb);
                                    return (
                                        <tr
                                            key={cb.id}
                                            onClick={() => onRowClick(cb)}
                                            className="border-b border-slate-100 last:border-0 hover:bg-amber-50/80 cursor-pointer transition-colors"
                                        >
                                            <td className="py-2.5 px-3">
                                                <span className="font-medium text-slate-900">{name}</span>
                                                <span className="text-slate-500 text-xs block">{company}</span>
                                            </td>
                                            <td className="py-2.5 px-3">
                                                <Badge className={cn("text-xs border", urgency.color)}>{urgency.label}</Badge>
                                            </td>
                                            <td className="py-2.5 px-3 text-slate-600">
                                                {cb.callbackDate ? formatCallbackDateTime(cb.callbackDate) : "—"}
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

// ============================================
// SDR CALLBACKS PAGE
// ============================================

export default function SDRCallbacksPage() {
    const { error: showError } = useToast();
    const onTelClick = useTelLinkHandler();
    const [callbacks, setCallbacks] = useState<Callback[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [callbacksFetchError, setCallbacksFetchError] = useState<string | null>(null);
    const [rescheduleCallback, setRescheduleCallback] = useState<Callback | null>(null);
    const [rescheduleDateValue, setRescheduleDateValue] = useState("");
    const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

    // Outcome after rappel
    const [outcomeCallback, setOutcomeCallback] = useState<Callback | null>(null);
    const [outcomeResult, setOutcomeResult] = useState<ActionResult | null>(null);
    const [outcomeNote, setOutcomeNote] = useState("");
    const [outcomeDate, setOutcomeDate] = useState("");
    const [outcomeSubmitting, setOutcomeSubmitting] = useState(false);

    // Filters (persisted in localStorage)
    const [missions, setMissions] = useState<Mission[]>([]);
    const [lists, setLists] = useState<ListItem[]>([]);
    const [selectedMissionId, setSelectedMissionId] = useState<string | undefined>(() =>
        typeof window !== "undefined" ? (localStorage.getItem("sdr_callbacks_mission") || "") : ""
    );
    const [selectedListId, setSelectedListId] = useState<string | undefined>(() =>
        typeof window !== "undefined" ? (localStorage.getItem("sdr_callbacks_list") || "") : ""
    );
    const [dateFrom, setDateFrom] = useState<string>("");
    const [dateTo, setDateTo] = useState<string>("");
    // "Voir les rappels des autres" — deliberately not persisted: every visit
    // starts on the SDR's own rappels.
    const [showOthers, setShowOthers] = useState(false);

    // View & Sort
    const [viewMode, setViewMode] = useState<"card" | "table">("table");
    const [sortKey, setSortKey] = useState<SortKey>("urgency");
    const [showStatsModal, setShowStatsModal] = useState(false);
    const [sortDir, setSortDir] = useState<SortDir>("asc");

    // Quick action inline (for table)
    const [submittingId, setSubmittingId] = useState<string | null>(null);

    // Unified drawer
    const [unifiedDrawerOpen, setUnifiedDrawerOpen] = useState(false);
    const [unifiedDrawerContactId, setUnifiedDrawerContactId] = useState<string | null>(null);
    const [unifiedDrawerCompanyId, setUnifiedDrawerCompanyId] = useState<string>("");
    const [unifiedDrawerMissionId, setUnifiedDrawerMissionId] = useState<string | undefined>();
    const [unifiedDrawerMissionName, setUnifiedDrawerMissionName] = useState<string | undefined>();
    const [unifiedDrawerInitialResult, setUnifiedDrawerInitialResult] = useState<string | undefined>();

    const openDrawerForCallback = (cb: Callback, e?: React.MouseEvent, initialResult?: string) => {
        if (e) e.stopPropagation();
        const companyId = cb.company?.id ?? cb.contact?.company?.id ?? "";
        if (!companyId) return;
        setUnifiedDrawerInitialResult(initialResult);
        setUnifiedDrawerContactId(cb.contact?.id ?? null);
        setUnifiedDrawerCompanyId(companyId);
        setUnifiedDrawerMissionId(cb.mission?.id);
        setUnifiedDrawerMissionName(cb.mission?.name);
        setUnifiedDrawerOpen(true);
    };

    const closeUnifiedDrawer = () => {
        setUnifiedDrawerOpen(false);
        setUnifiedDrawerContactId(null);
        setUnifiedDrawerCompanyId("");
        setUnifiedDrawerMissionId(undefined);
        setUnifiedDrawerMissionName(undefined);
        setUnifiedDrawerInitialResult(undefined);
    };

    const openReschedule = (cb: Callback, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setRescheduleCallback(cb);
        setRescheduleDateValue(cb.callbackDate ? toLocalInputValue(new Date(cb.callbackDate)) : "");
    };

    const submitReschedule = async () => {
        if (!rescheduleCallback || !rescheduleDateValue) return;
        setRescheduleSubmitting(true);
        try {
            const res = await fetch(`/api/actions/${rescheduleCallback.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ callbackDate: new Date(rescheduleDateValue).toISOString() }),
            });
            const json = await res.json();
            if (json.success) {
                setCallbacks((prev) =>
                    prev.map((c) =>
                        c.id === rescheduleCallback.id
                            ? { ...c, callbackDate: new Date(rescheduleDateValue).toISOString() }
                            : c
                    )
                );
                setRescheduleCallback(null);
            } else {
                showError(json.error || "Erreur lors du report du rappel");
            }
        } catch (err) {
            console.error("Reschedule failed:", err);
            showError("Erreur de connexion");
        } finally {
            setRescheduleSubmitting(false);
        }
    };

    const openOutcome = (cb: Callback, result: ActionResult, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        // "RDV pris" goes through the action drawer's calendar so the meeting gets a slot
        // and the right commercial — a note-only popup saved RDVs with no commercial.
        if (result === "MEETING_BOOKED") {
            openDrawerForCallback(cb, undefined, "MEETING_BOOKED");
            return;
        }
        setOutcomeCallback(cb);
        setOutcomeResult(result);
        setOutcomeNote("");
        setOutcomeDate(toLocalInputValue(nextWorkingDayAt9()));
    };

    const submitOutcome = async () => {
        if (!outcomeCallback || !outcomeResult) return;
        const noteRequired =
            outcomeResult === "INTERESTED" ||
            outcomeResult === "CALLBACK_REQUESTED" ||
            outcomeResult === "ENVOIE_MAIL";
        if (noteRequired && !outcomeNote.trim()) return;
        if (outcomeResult === "CALLBACK_REQUESTED" && !outcomeDate) return;
        setOutcomeSubmitting(true);
        try {
            const res = await fetch("/api/actions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contactId: outcomeCallback.contact?.id ?? undefined,
                    companyId: outcomeCallback.contact ? undefined : outcomeCallback.company?.id,
                    campaignId: outcomeCallback.campaignId,
                    channel:
                        outcomeResult === "ENVOIE_MAIL"
                            ? "EMAIL"
                            : outcomeCallback.channel === "EMAIL"
                                ? "EMAIL"
                                : outcomeCallback.channel === "LINKEDIN"
                                    ? "LINKEDIN"
                                    : "CALL",
                    // Same status as the callback being worked (RELANCE stays RELANCE);
                    // the API maps it to the mission's configured code.
                    result: outcomeResult === "CALLBACK_REQUESTED" ? (outcomeCallback.result ?? "CALLBACK_REQUESTED") : outcomeResult,
                    note: outcomeNote.trim() || (outcomeResult === "MEETING_BOOKED" ? "RDV pris suite au rappel" : undefined),
                    callbackDate: outcomeResult === "CALLBACK_REQUESTED" ? new Date(outcomeDate).toISOString() : undefined,
                }),
            });
            const json = await res.json();
            if (json.success) {
                setCallbacks((prev) => prev.filter((c) => c.id !== outcomeCallback.id));
                setOutcomeCallback(null);
                setOutcomeResult(null);
                setOutcomeNote("");
            } else {
                showError(json.error || "Erreur lors de l'enregistrement");
            }
        } catch (err) {
            console.error("Outcome failed:", err);
            showError("Erreur de connexion");
        } finally {
            setOutcomeSubmitting(false);
        }
    };

    // Quick action inline for table view
    const handleQuickOutcome = async (cb: Callback, result: ActionResult) => {
        setSubmittingId(cb.id);
        try {
            const res = await fetch("/api/actions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contactId: cb.contact?.id ?? undefined,
                    companyId: cb.contact ? undefined : cb.company?.id,
                    campaignId: cb.campaignId,
                    channel: cb.channel === "EMAIL" ? "EMAIL" : cb.channel === "LINKEDIN" ? "LINKEDIN" : "CALL",
                    result,
                    note: result === "NO_RESPONSE" ? "Pas de réponse au rappel" : result === "MEETING_BOOKED" ? "RDV pris suite au rappel" : undefined,
                }),
            });
            const json = await res.json();
            if (json.success) {
                setCallbacks((prev) => prev.filter((c) => c.id !== cb.id));
            } else {
                showError(json.error || "Erreur lors de l'enregistrement");
            }
        } catch {
            showError("Erreur de connexion");
        }
        setSubmittingId(null);
    };

    const CALLBACKS_CACHE_KEY = "sdr_callbacks_cache";

    const fetchCallbacksAbortRef = useRef<AbortController | null>(null);
    const fetchCallbacks = useCallback(async () => {
        fetchCallbacksAbortRef.current?.abort();
        const controller = new AbortController();
        fetchCallbacksAbortRef.current = controller;
        const signal = controller.signal;
        const filterKey = `${selectedMissionId ?? ""}|${selectedListId ?? ""}|${dateFrom}|${dateTo}|${showOthers ? "all" : "mine"}`;
        try {
            setIsLoading(true);
            const params = new URLSearchParams();
            if (selectedMissionId) params.set("missionId", selectedMissionId);
            if (selectedListId) params.set("listId", selectedListId);
            if (dateFrom) params.set("dateFrom", new Date(`${dateFrom}T00:00:00`).toISOString());
            if (dateTo) params.set("dateTo", new Date(`${dateTo}T23:59:59.999`).toISOString());
            if (showOthers) params.set("includeOthers", "true");
            const res = await fetch(`/api/sdr/callbacks?${params.toString()}`, { signal });
            const json = await res.json();
            if (signal.aborted) return;
            if (json.success) {
                setCallbacksFetchError(null);
                setCallbacks(json.data);
                try {
                    if (typeof sessionStorage !== "undefined") {
                        sessionStorage.setItem(CALLBACKS_CACHE_KEY, JSON.stringify({ filterKey, data: json.data, ts: Date.now() }));
                    }
                } catch {
                    // ignore storage errors
                }
            } else {
                setCallbacksFetchError("Impossible de charger les rappels");
                showError("Impossible de charger les rappels");
            }
        } catch (err) {
            if ((err as Error).name === "AbortError") return;
            console.error("Failed to fetch callbacks:", err);
            setCallbacksFetchError("Impossible de charger les rappels");
            showError("Impossible de charger les rappels");
        } finally {
            if (!signal.aborted) setIsLoading(false);
            if (fetchCallbacksAbortRef.current === controller) fetchCallbacksAbortRef.current = null;
        }
    }, [selectedMissionId, selectedListId, dateFrom, dateTo, showOthers, showError]);

    // Restore cached callbacks for current filters so table/cards show instantly while refetching
    useEffect(() => {
        const filterKey = `${selectedMissionId ?? ""}|${selectedListId ?? ""}|${dateFrom}|${dateTo}|${showOthers ? "all" : "mine"}`;
        try {
            if (typeof sessionStorage !== "undefined") {
                const raw = sessionStorage.getItem(CALLBACKS_CACHE_KEY);
                if (raw) {
                    const parsed = JSON.parse(raw) as { filterKey?: string; data?: Callback[] };
                    if (parsed.filterKey === filterKey && Array.isArray(parsed.data)) {
                        setCallbacks(parsed.data);
                        setCallbacksFetchError(null);
                    }
                }
            }
        } catch {
            // ignore
        }
    }, [selectedMissionId, selectedListId, dateFrom, dateTo, showOthers]);

    useEffect(() => {
        fetch("/api/sdr/missions")
            .then((res) => res.json())
            .then((json) => {
                if (json.success && Array.isArray(json.data)) {
                    setMissions(json.data);
                }
            })
            .catch(() => {
                showError("Impossible de charger les missions");
            });
    }, [showError]);

    useEffect(() => {
        fetch("/api/sdr/lists")
            .then((res) => res.json())
            .then((json) => {
                if (json.success && Array.isArray(json.data)) {
                    setLists(json.data);
                }
            })
            .catch(() => {
                showError("Impossible de charger les listes");
            });
    }, [showError]);

    useEffect(() => {
        fetchCallbacks();
        return () => fetchCallbacksAbortRef.current?.abort();
    }, [fetchCallbacks]);

    // Sorted callbacks
    const sortedCallbacks = useMemo(() => {
        const sorted = [...callbacks].sort((a, b) => {
            let cmp = 0;
            switch (sortKey) {
                case "urgency":
                    cmp = getUrgencyLevel(a).sortPriority - getUrgencyLevel(b).sortPriority;
                    if (cmp === 0) {
                        const dateA = a.callbackDate ? new Date(a.callbackDate).getTime() : Infinity;
                        const dateB = b.callbackDate ? new Date(b.callbackDate).getTime() : Infinity;
                        cmp = dateA - dateB;
                    }
                    break;
                case "date":
                    const dateA = a.callbackDate ? new Date(a.callbackDate).getTime() : Infinity;
                    const dateB = b.callbackDate ? new Date(b.callbackDate).getTime() : Infinity;
                    cmp = dateA - dateB;
                    break;
                case "name":
                    const nameA = a.contact ? `${a.contact.firstName || ""} ${a.contact.lastName || ""}`.trim() : a.company?.name || "";
                    const nameB = b.contact ? `${b.contact.firstName || ""} ${b.contact.lastName || ""}`.trim() : b.company?.name || "";
                    cmp = nameA.localeCompare(nameB);
                    break;
                case "mission":
                    cmp = (a.mission?.name || "").localeCompare(b.mission?.name || "");
                    break;
            }
            return sortDir === "desc" ? -cmp : cmp;
        });
        return sorted;
    }, [callbacks, sortKey, sortDir]);

    // Stats
    const overdueCount = callbacks.filter(c => getUrgencyLevel(c).level === "overdue").length;
    const dueNowCount = callbacks.filter(c => getUrgencyLevel(c).level === "due_now").length;

    const asCallback = (cb: BoardCallback) => cb as Callback;
    return (
        <div className="animate-fade-in">
            <CallbacksBoard
                callbacks={sortedCallbacks}
                loading={isLoading && callbacks.length === 0}
                error={callbacksFetchError}
                onRetry={() => {
                    setCallbacksFetchError(null);
                    fetchCallbacks();
                }}
                missions={missions.map((m) => ({ id: m.id, name: m.name }))}
                missionId={selectedMissionId}
                onMission={(v) => {
                    setSelectedMissionId(v || undefined);
                    if (typeof window !== "undefined") localStorage.setItem("sdr_callbacks_mission", v || "");
                    if (v) {
                        setSelectedListId(undefined);
                        if (typeof window !== "undefined") localStorage.removeItem("sdr_callbacks_list");
                    }
                }}
                lists={(selectedMissionId ? lists.filter((l) => l.mission.id === selectedMissionId) : lists).map((l) => ({ id: l.id, name: l.name }))}
                listId={selectedListId}
                onList={(v) => {
                    setSelectedListId(v || undefined);
                    if (typeof window !== "undefined") {
                        if (v) localStorage.setItem("sdr_callbacks_list", v);
                        else localStorage.removeItem("sdr_callbacks_list");
                    }
                }}
                dateFrom={dateFrom}
                dateTo={dateTo}
                onDateFrom={setDateFrom}
                onDateTo={setDateTo}
                showOthers={showOthers}
                onShowOthers={setShowOthers}
                submittingId={submittingId}
                onOpen={(cb) => openDrawerForCallback(asCallback(cb))}
                onDial={(e, cb) => onTelClick(e, callbackDialTarget(asCallback(cb)))}
                onMeeting={(cb) => openOutcome(asCallback(cb), "MEETING_BOOKED")}
                onInterested={(cb) => openOutcome(asCallback(cb), "INTERESTED")}
                onNoAnswer={(cb) => handleQuickOutcome(asCallback(cb), "NO_RESPONSE")}
                onReschedule={(cb) => openReschedule(asCallback(cb))}
                onStats={() => setShowStatsModal(true)}
            />

            {/* Unified Action Drawer — mount only when open */}
            {unifiedDrawerOpen && unifiedDrawerCompanyId && (
                <UnifiedActionDrawer
                    isOpen={unifiedDrawerOpen}
                    onClose={closeUnifiedDrawer}
                    contactId={unifiedDrawerContactId}
                    companyId={unifiedDrawerCompanyId}
                    missionId={unifiedDrawerMissionId}
                    missionName={unifiedDrawerMissionName}
                    enableGooglePhoneLookup
                    initialResult={unifiedDrawerInitialResult}
                    onActionRecorded={fetchCallbacks}
                />
            )}

            {/* Stats modal */}
            <Modal
                isOpen={showStatsModal}
                onClose={() => setShowStatsModal(false)}
                title="Statistiques des rappels"
                description={selectedMissionId ? missions.find((m) => m.id === selectedMissionId)?.name : "Tous les rappels"}
                size="xl"
            >
                <CallbacksStatsModalBody
                    callbacks={sortedCallbacks}
                    getUrgencyLevel={getUrgencyLevel}
                    formatCallbackDateTime={formatCallbackDateTime}
                    onRowClick={(cb) => {
                        openDrawerForCallback(cb);
                        setShowStatsModal(false);
                    }}
                />
            </Modal>

            {/* Outcome modal */}
            <Modal
                isOpen={!!outcomeCallback && !!outcomeResult}
                onClose={() => { setOutcomeCallback(null); setOutcomeResult(null); setOutcomeNote(""); }}
                title={outcomeResult ? `Résultat du rappel — ${ACTION_RESULT_LABELS[outcomeResult]}` : ""}
                description={outcomeCallback ? (outcomeCallback.contact ? `${outcomeCallback.contact.firstName ?? ""} ${outcomeCallback.contact.lastName ?? ""}`.trim() || outcomeCallback.company?.name : outcomeCallback.company?.name) ?? "" : ""}
                size="sm"
            >
                {outcomeCallback && outcomeResult && (
                    <div className="space-y-4">
                        {(outcomeResult === "INTERESTED" || outcomeResult === "CALLBACK_REQUESTED" || outcomeResult === "ENVOIE_MAIL") && (
                            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                Une note est requise pour ce résultat.
                            </p>
                        )}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-2">
                                {(outcomeResult === "INTERESTED" || outcomeResult === "CALLBACK_REQUESTED" || outcomeResult === "ENVOIE_MAIL") ? "Note *" : "Note (optionnel)"}
                            </label>
                            <textarea
                                value={outcomeNote}
                                onChange={(e) => setOutcomeNote(e.target.value)}
                                placeholder="Ex: RDV confirmé jeudi 14h, Intéressé par la démo..."
                                rows={3}
                                maxLength={500}
                                className="w-full px-4 py-3 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
                            />
                            <p className="text-xs text-slate-400 mt-1 text-right">{outcomeNote.length}/500</p>
                        </div>
                        {outcomeResult === "CALLBACK_REQUESTED" && (
                            <DateTimePicker
                                label="Nouveau rappel le *"
                                value={outcomeDate}
                                onChange={setOutcomeDate}
                                placeholder="Choisir date et heure…"
                                min={toLocalInputValue(new Date())}
                            />
                        )}
                        <ModalFooter>
                            <Button variant="ghost" onClick={() => { setOutcomeCallback(null); setOutcomeResult(null); setOutcomeNote(""); }}>
                                Annuler
                            </Button>
                            <Button
                                variant="primary"
                                onClick={submitOutcome}
                                disabled={outcomeSubmitting || ((outcomeResult === "INTERESTED" || outcomeResult === "CALLBACK_REQUESTED" || outcomeResult === "ENVOIE_MAIL") && !outcomeNote.trim()) || (outcomeResult === "CALLBACK_REQUESTED" && !outcomeDate)}
                                isLoading={outcomeSubmitting}
                            >
                                Enregistrer
                            </Button>
                        </ModalFooter>
                    </div>
                )}
            </Modal>

            {/* Reschedule modal */}
            <Modal
                isOpen={!!rescheduleCallback}
                onClose={() => setRescheduleCallback(null)}
                title="Reprogrammer le rappel"
                description={rescheduleCallback ? (rescheduleCallback.mission?.name ? `Mission: ${rescheduleCallback.mission.name}` : "Choisissez une nouvelle date") : ""}
                size="sm"
            >
                {rescheduleCallback && (
                    <div className="space-y-4">
                        {rescheduleCallback.sdr && (
                            <p className="text-sm text-slate-600">
                                <span className="font-medium">SDR:</span> {rescheduleCallback.sdr.name}
                            </p>
                        )}
                        {rescheduleCallback.note && (
                            <p className="text-sm text-slate-500 italic border-l-2 border-slate-200 pl-2">
                                &quot;{rescheduleCallback.note}&quot;
                            </p>
                        )}
                        {/* Quick reschedule buttons */}
                        <div>
                            <label className="block text-xs font-medium text-slate-500 uppercase tracking-wider mb-2">Raccourcis rapides</label>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    { label: "Dans 1h", ms: 60 * 60 * 1000 },
                                    { label: "Dans 2h", ms: 2 * 60 * 60 * 1000 },
                                    { label: "Demain 9h", ms: null, fn: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; } },
                                    { label: "Demain 14h", ms: null, fn: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(14, 0, 0, 0); return d; } },
                                    { label: "Lundi 9h", ms: null, fn: () => { const d = new Date(); const dayOfWeek = d.getDay(); const daysUntilMonday = dayOfWeek === 0 ? 1 : 8 - dayOfWeek; d.setDate(d.getDate() + daysUntilMonday); d.setHours(9, 0, 0, 0); return d; } },
                                ].map((shortcut) => (
                                    <button
                                        key={shortcut.label}
                                        type="button"
                                        onClick={() => {
                                            const date = shortcut.fn ? shortcut.fn() : new Date(Date.now() + (shortcut.ms || 0));
                                            setRescheduleDateValue(toLocalInputValue(date));
                                        }}
                                        className="px-3 py-1.5 text-xs font-medium border border-amber-200 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors"
                                    >
                                        {shortcut.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <DateTimePicker
                                label="Nouvelle date et heure"
                                value={rescheduleDateValue}
                                onChange={setRescheduleDateValue}
                                placeholder="Choisir date et heure…"
                                min={toLocalInputValue(new Date())}
                                triggerClassName="border-amber-200 focus:ring-amber-400/40 focus:border-amber-400"
                            />
                        </div>
                        <ModalFooter>
                            <Button variant="ghost" onClick={() => setRescheduleCallback(null)}>
                                Annuler
                            </Button>
                            <Button
                                variant="primary"
                                onClick={submitReschedule}
                                disabled={!rescheduleDateValue || rescheduleSubmitting}
                                isLoading={rescheduleSubmitting}
                            >
                                Enregistrer
                            </Button>
                        </ModalFooter>
                    </div>
                )}
            </Modal>
        </div>
    );
}
