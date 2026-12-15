"use client";

// ============================================
// SDR « Rappels » — the board (components/sdr/agenda/CallbacksBoard.tsx) plus
// what closes a rappel: the action drawer, « Intéressé » (note required),
// « Ne répond pas » (one click, undoable for 5 s), « Reprogrammer ».
//
// « Ne répond pas » is a delayed commit: the row leaves at once, the action is
// POSTed 5 s later unless « Annuler » is pressed. Nothing reaches the server
// before the delay, so undo never has to delete or re-create anything. Pending
// commits are sent at once (keepalive) when the page is left or hidden.
// ============================================

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Modal, ModalFooter, Textarea, useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { formatCallbackDateTime } from "@/lib/utils/parseDateFromNote";
import { ACTION_RESULT_LABELS } from "@/lib/types";
import { CALLBACK_BUCKET_LABELS, callbackBucket, type CallbackBucket } from "@/lib/callbacks/due";
import { cn } from "@/lib/utils";
import { BUCKET_ORDER, CallbacksBoard, companyOf, nameOf, type BoardCallback } from "@/components/sdr/agenda/CallbacksBoard";
import { EMAIL_OPENS_QUERY_KEY, EmailOpensBand } from "@/components/sdr/agenda/EmailOpensBand";
import { useTelLinkHandler, type DialTarget } from "@/components/telephony/softphone-context";
import { RescheduleMeetingModal } from "@/app/sdr/meetings/_components/modals/RescheduleMeetingModal";
import { toLocalDatetimeInput } from "@/app/sdr/meetings/_lib/formatters";

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false }
);

/** The rail's Agenda badge (components/sdr/home/data.ts). */
const RAIL_CALLBACKS_DUE_KEY = ["sdr", "rail", "callbacks-due"] as const;
const CALLBACKS_CACHE_KEY = "sdr_callbacks_cache";
const MISSION_STORAGE_KEY = "sdr_callbacks_mission";
const LIST_STORAGE_KEY = "sdr_callbacks_list";
/** How long « Ne répond pas » can be undone before it is sent. */
const UNDO_DELAY_MS = 5000;
/** The list refreshes on its own this often while the tab is visible. */
const REFETCH_INTERVAL_MS = 2 * 60 * 1000;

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

/** The action a « Ne répond pas » writes. */
function noAnswerBody(cb: Callback) {
    return JSON.stringify({
        contactId: cb.contact?.id ?? undefined,
        companyId: cb.contact ? undefined : cb.company?.id,
        campaignId: cb.campaignId,
        channel: cb.channel === "EMAIL" ? "EMAIL" : cb.channel === "LINKEDIN" ? "LINKEDIN" : "CALL",
        result: "NO_RESPONSE",
        note: "Pas de réponse au rappel",
    });
}

function byDate(a: Callback, b: Callback): number {
    const ta = a.callbackDate ? new Date(a.callbackDate).getTime() : Infinity;
    const tb = b.callbackDate ? new Date(b.callbackDate).getTime() : Infinity;
    return ta - tb;
}

// ============================================
// STATISTICS — the same buckets and the same rows as the board
// ============================================

const BUCKET_TONE: Record<CallbackBucket, string> = {
    late: "bg-danger-soft text-danger-ink",
    now: "bg-warning-soft text-warning-ink",
    today: "bg-surface-2 text-ink",
    tomorrow: "bg-surface-2 text-ink",
    later: "bg-surface-2 text-ink",
    undated: "bg-surface-2 text-ink-2",
};

function CallbacksStatsModalBody({
    callbacks,
    now,
    onOpen,
}: {
    callbacks: Callback[];
    now: Date;
    onOpen: (cb: Callback) => void;
}) {
    const rows = useMemo(
        () =>
            callbacks
                .map((cb) => ({ cb, bucket: callbackBucket(cb.callbackDate, now) }))
                .sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket) || byDate(a.cb, b.cb)),
        [callbacks, now],
    );
    const byBucket = useMemo(() => {
        const map = Object.fromEntries(BUCKET_ORDER.map((b) => [b, 0])) as Record<CallbackBucket, number>;
        for (const r of rows) map[r.bucket] += 1;
        return map;
    }, [rows]);
    const byMission = useMemo(() => {
        const map: Record<string, number> = {};
        callbacks.forEach((cb) => {
            const name = cb.mission?.name ?? "Sans mission";
            map[name] = (map[name] ?? 0) + 1;
        });
        return Object.entries(map).sort((a, b) => b[1] - a[1]);
    }, [callbacks]);

    return (
        <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                <div className="rounded-panel border border-transparent bg-surface-2 p-3 shadow-edge">
                    <dt className="text-[12px] font-medium text-ink-3">Total</dt>
                    <dd className="text-[20px] font-semibold text-ink tabular-nums">{callbacks.length}</dd>
                </div>
                {BUCKET_ORDER.map((b) => (
                    <div key={b} className={cn("rounded-panel border border-transparent p-3 shadow-edge", BUCKET_TONE[b])}>
                        <dt className="text-[12px] font-medium">{CALLBACK_BUCKET_LABELS[b]}</dt>
                        <dd className="text-[20px] font-semibold tabular-nums">{byBucket[b]}</dd>
                    </div>
                ))}
            </dl>
            <section aria-labelledby="stats-missions">
                <h3 id="stats-missions" className="mb-2 text-[14px] font-semibold text-ink">Par mission</h3>
                <ul className="flex flex-wrap gap-2">
                    {byMission.map(([name, count]) => (
                        <li key={name} className="rounded-full bg-surface-2 px-2.5 py-1 text-[13px] text-ink-2">
                            {name} : <span className="font-semibold tabular-nums">{count}</span>
                        </li>
                    ))}
                </ul>
            </section>
            <section aria-labelledby="stats-list">
                <h3 id="stats-list" className="mb-2 text-[14px] font-semibold text-ink">Les rappels affichés</h3>
                {rows.length === 0 ? (
                    <p className="rounded-panel bg-surface-2 py-8 text-center text-[14px] text-ink-3">
                        Aucun rappel avec ces filtres. Fermez cette fenêtre et effacez les filtres pour tout revoir.
                    </p>
                ) : (
                    <div className="max-h-[320px] overflow-y-auto rounded-panel border border-transparent shadow-edge">
                        <table className="bui-table w-full text-[14px]">
                            <thead className="sticky top-0 bg-surface-2">
                                <tr>
                                    <th scope="col" className="px-3 py-2.5 text-left font-medium text-ink-2">Contact et société</th>
                                    <th scope="col" className="px-3 py-2.5 text-left font-medium text-ink-2">Quand</th>
                                    <th scope="col" className="px-3 py-2.5 text-left font-medium text-ink-2">Date</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(({ cb, bucket }) => {
                                    const name = nameOf(cb);
                                    const company = companyOf(cb);
                                    return (
                                        <tr key={cb.id} className="border-b border-line-subtle transition-colors last:border-0 hover:bg-surface-2">
                                            <td className="px-3 py-2.5">
                                                <button
                                                    type="button"
                                                    onClick={() => onOpen(cb)}
                                                    className={cn("rounded-control text-left font-medium text-ink hover:underline hover:underline-offset-4", FOCUS_RING)}
                                                >
                                                    {name}
                                                </button>
                                                {company && <span className="block text-[12px] text-ink-3">{company}</span>}
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[12px] font-medium", BUCKET_TONE[bucket])}>
                                                    {CALLBACK_BUCKET_LABELS[bucket]}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5 text-ink-2 tabular-nums">
                                                {cb.callbackDate ? formatCallbackDateTime(cb.callbackDate) : "Sans date"}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}

// ============================================
// SDR CALLBACKS PAGE
// ============================================

export default function SDRCallbacksPage() {
    const { error: showError, success: showSuccess, addToast } = useToast();
    const queryClient = useQueryClient();
    const onTelClick = useTelLinkHandler();
    const [callbacks, setCallbacks] = useState<Callback[]>([]);
    const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
    const [isLoading, setIsLoading] = useState(true);
    const [callbacksFetchError, setCallbacksFetchError] = useState<string | null>(null);
    const [rescheduleCallback, setRescheduleCallback] = useState<Callback | null>(null);
    const [rescheduleDateValue, setRescheduleDateValue] = useState("");
    const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

    // « Intéressé »: the only outcome that needs a note before it closes the rappel.
    const [outcomeCallback, setOutcomeCallback] = useState<Callback | null>(null);
    const [outcomeNote, setOutcomeNote] = useState("");
    const [outcomeError, setOutcomeError] = useState<string | null>(null);
    const [outcomeSubmitting, setOutcomeSubmitting] = useState(false);

    // Filters (mission and list persisted in localStorage, shown on the board)
    const [missions, setMissions] = useState<Mission[] | null>(null);
    const [lists, setLists] = useState<ListItem[] | null>(null);
    const [selectedMissionId, setSelectedMissionId] = useState<string | undefined>(() =>
        typeof window !== "undefined" ? (localStorage.getItem(MISSION_STORAGE_KEY) || undefined) : undefined
    );
    const [selectedListId, setSelectedListId] = useState<string | undefined>(() =>
        typeof window !== "undefined" ? (localStorage.getItem(LIST_STORAGE_KEY) || undefined) : undefined
    );
    const [dateFrom, setDateFrom] = useState<string>("");
    const [dateTo, setDateTo] = useState<string>("");
    // "Voir les rappels des autres" — deliberately not persisted: every visit
    // starts on the SDR's own rappels.
    const [showOthers, setShowOthers] = useState(false);

    const [statsRows, setStatsRows] = useState<Callback[] | null>(null);
    const [statsNow, setStatsNow] = useState(() => new Date());

    // Unified drawer
    const [unifiedDrawerOpen, setUnifiedDrawerOpen] = useState(false);
    const [unifiedDrawerContactId, setUnifiedDrawerContactId] = useState<string | null>(null);
    const [unifiedDrawerCompanyId, setUnifiedDrawerCompanyId] = useState<string>("");
    const [unifiedDrawerMissionId, setUnifiedDrawerMissionId] = useState<string | undefined>();
    const [unifiedDrawerMissionName, setUnifiedDrawerMissionName] = useState<string | undefined>();
    const [unifiedDrawerInitialResult, setUnifiedDrawerInitialResult] = useState<string | undefined>();

    const filterKey = `${selectedMissionId ?? ""}|${selectedListId ?? ""}|${dateFrom}|${dateTo}|${showOthers ? "all" : "mine"}`;
    const filterKeyRef = useRef(filterKey);
    filterKeyRef.current = filterKey;

    // ---------- cache: what the board shows, so a return to the page is instant ----------
    const writeCache = useCallback((data: Callback[]) => {
        try {
            sessionStorage.setItem(CALLBACKS_CACHE_KEY, JSON.stringify({ filterKey: filterKeyRef.current, data, ts: Date.now() }));
        } catch {
            // storage full or unavailable: the next fetch fills the board anyway
        }
    }, []);

    /** Every local change to the list also lands in the cache: a closed rappel never comes back on return. */
    const updateCallbacks = useCallback(
        (updater: (prev: Callback[]) => Callback[]) => {
            setCallbacks((prev) => {
                const next = updater(prev);
                writeCache(next);
                return next;
            });
        },
        [writeCache],
    );

    const refreshRailBadge = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: RAIL_CALLBACKS_DUE_KEY });
    }, [queryClient]);

    // ---------- « Ne répond pas »: delayed commit with undo ----------
    const pendingRef = useRef(new Map<string, { cb: Callback; timer: number }>());

    const commitNoAnswer = useCallback(
        async (id: string) => {
            const pending = pendingRef.current.get(id);
            if (!pending) return;
            pendingRef.current.delete(id);
            window.clearTimeout(pending.timer);
            const name = nameOf(pending.cb);
            try {
                const res = await fetch("/api/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: noAnswerBody(pending.cb),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok || !json?.success) throw new Error(json?.error || "");
                refreshRailBadge();
            } catch (err) {
                // Put the row back: the rappel is still open on the server.
                updateCallbacks((prev) => (prev.some((c) => c.id === id) ? prev : [...prev, pending.cb].sort(byDate)));
                const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
                showError(`Le rappel de ${name} n'a pas été noté Ne répond pas${detail}`, "Il est revenu dans la liste. Réessayez.");
            }
        },
        [refreshRailBadge, showError, updateCallbacks],
    );

    const undoNoAnswer = useCallback(
        (id: string) => {
            const pending = pendingRef.current.get(id);
            if (!pending) return;
            window.clearTimeout(pending.timer);
            pendingRef.current.delete(id);
            updateCallbacks((prev) => (prev.some((c) => c.id === id) ? prev : [...prev, pending.cb].sort(byDate)));
        },
        [updateCallbacks],
    );

    const markNoAnswer = (cb: Callback) => {
        if (pendingRef.current.has(cb.id)) return;
        const timer = window.setTimeout(() => void commitNoAnswer(cb.id), UNDO_DELAY_MS);
        pendingRef.current.set(cb.id, { cb, timer });
        updateCallbacks((prev) => prev.filter((c) => c.id !== cb.id));
        addToast({
            type: "info",
            title: `Rappel de ${nameOf(cb)} noté Ne répond pas`,
            duration: UNDO_DELAY_MS,
            action: { label: "Annuler", onClick: () => undoNoAnswer(cb.id) },
        });
    };

    // Leaving or hiding the page sends what is pending at once (keepalive survives the unload).
    useEffect(() => {
        const pending = pendingRef.current;
        const flushAll = () => {
            if (pending.size === 0) return;
            for (const [id, p] of pending) {
                window.clearTimeout(p.timer);
                pending.delete(id);
                void fetch("/api/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: noAnswerBody(p.cb),
                    keepalive: true,
                }).catch(() => undefined);
            }
            refreshRailBadge();
        };
        const onVisibility = () => {
            if (document.visibilityState === "hidden") flushAll();
        };
        window.addEventListener("pagehide", flushAll);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("pagehide", flushAll);
            document.removeEventListener("visibilitychange", onVisibility);
            flushAll();
        };
    }, [refreshRailBadge]);

    // ---------- drawer ----------
    const openDrawerForCallback = (cb: Callback, initialResult?: string) => {
        const companyId = cb.company?.id ?? cb.contact?.company?.id ?? "";
        if (!companyId) {
            showError(
                `Impossible d'ouvrir la fiche de ${nameOf(cb)}`,
                "Ce rappel n'est rattaché à aucune société. Appelez depuis le bouton Appeler, puis prévenez votre manager.",
            );
            return;
        }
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

    // ---------- reschedule ----------
    const openReschedule = (cb: Callback) => {
        setRescheduleCallback(cb);
        setRescheduleDateValue(cb.callbackDate ? toLocalDatetimeInput(new Date(cb.callbackDate)) : "");
    };

    const submitReschedule = async () => {
        if (!rescheduleCallback || !rescheduleDateValue) return;
        const target = rescheduleCallback;
        const iso = new Date(rescheduleDateValue).toISOString();
        setRescheduleSubmitting(true);
        try {
            const res = await fetch(`/api/actions/${target.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ callbackDate: iso }),
            });
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) {
                updateCallbacks((prev) => prev.map((c) => (c.id === target.id ? { ...c, callbackDate: iso } : c)));
                setRescheduleCallback(null);
                refreshRailBadge();
                showSuccess(`Rappel de ${nameOf(target)} reprogrammé`, formatCallbackDateTime(iso));
            } else {
                showError("Le rappel n'a pas été reprogrammé", json?.error ? `${json.error}. Réessayez.` : "Réessayez dans un instant.");
            }
        } catch {
            showError("Le rappel n'a pas été reprogrammé", "La connexion a échoué. Vérifiez-la, puis réessayez.");
        } finally {
            setRescheduleSubmitting(false);
        }
    };

    // ---------- outcomes ----------
    const openMeeting = (cb: Callback) => {
        // "RDV pris" goes through the action drawer's calendar so the meeting gets a slot
        // and the right commercial — a note-only popup saved RDVs with no commercial.
        openDrawerForCallback(cb, "MEETING_BOOKED");
    };

    const openInterested = (cb: Callback) => {
        setOutcomeCallback(cb);
        setOutcomeNote("");
        setOutcomeError(null);
    };

    const closeOutcome = () => {
        setOutcomeCallback(null);
        setOutcomeNote("");
        setOutcomeError(null);
    };

    const submitOutcome = async () => {
        if (!outcomeCallback) return;
        if (!outcomeNote.trim()) {
            setOutcomeError("Écrivez une note : ce qui intéresse le prospect et la suite prévue.");
            return;
        }
        const target = outcomeCallback;
        setOutcomeSubmitting(true);
        try {
            const res = await fetch("/api/actions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contactId: target.contact?.id ?? undefined,
                    companyId: target.contact ? undefined : target.company?.id,
                    campaignId: target.campaignId,
                    channel: target.channel === "EMAIL" ? "EMAIL" : target.channel === "LINKEDIN" ? "LINKEDIN" : "CALL",
                    result: "INTERESTED",
                    note: outcomeNote.trim(),
                }),
            });
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) {
                updateCallbacks((prev) => prev.filter((c) => c.id !== target.id));
                closeOutcome();
                refreshRailBadge();
                showSuccess(`Rappel de ${nameOf(target)} noté Intéressé`);
            } else {
                setOutcomeError(json?.error ? `Le résultat n'a pas été enregistré : ${json.error}. Réessayez.` : "Le résultat n'a pas été enregistré. Réessayez.");
            }
        } catch {
            setOutcomeError("Le résultat n'a pas été enregistré : la connexion a échoué. Vérifiez-la, puis réessayez.");
        } finally {
            setOutcomeSubmitting(false);
        }
    };

    // ---------- loading ----------
    const fetchCallbacksAbortRef = useRef<AbortController | null>(null);
    const lastFetchRef = useRef(Date.now());
    const fetchCallbacks = useCallback(async () => {
        fetchCallbacksAbortRef.current?.abort();
        const controller = new AbortController();
        fetchCallbacksAbortRef.current = controller;
        const signal = controller.signal;
        try {
            setIsLoading(true);
            const params = new URLSearchParams();
            if (selectedMissionId) params.set("missionId", selectedMissionId);
            if (selectedListId) params.set("listId", selectedListId);
            if (dateFrom) params.set("dateFrom", new Date(`${dateFrom}T00:00:00`).toISOString());
            if (dateTo) params.set("dateTo", new Date(`${dateTo}T23:59:59.999`).toISOString());
            if (showOthers) params.set("includeOthers", "true");
            const res = await fetch(`/api/sdr/callbacks?${params.toString()}`, { signal });
            const json = await res.json().catch(() => null);
            if (signal.aborted) return;
            if (res.ok && json?.success && Array.isArray(json.data)) {
                setCallbacksFetchError(null);
                lastFetchRef.current = Date.now();
                // A « Ne répond pas » still in its undo window is not on the server yet: keep it hidden.
                const data = (json.data as Callback[]).filter((c) => !pendingRef.current.has(c.id));
                setCallbacks(data);
                setTotalCount(typeof json.pagination?.total === "number" ? json.pagination.total : undefined);
                writeCache(data);
            } else {
                setCallbacksFetchError("load");
            }
        } catch (err) {
            if ((err as Error).name === "AbortError") return;
            console.error("Failed to fetch callbacks:", err);
            setCallbacksFetchError("load");
        } finally {
            if (!signal.aborted) setIsLoading(false);
            if (fetchCallbacksAbortRef.current === controller) fetchCallbacksAbortRef.current = null;
        }
    }, [selectedMissionId, selectedListId, dateFrom, dateTo, showOthers, writeCache]);

    // Restore cached callbacks for current filters so the board shows instantly while refetching
    useEffect(() => {
        try {
            const raw = sessionStorage.getItem(CALLBACKS_CACHE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as { filterKey?: string; data?: Callback[] };
                if (parsed.filterKey === filterKey && Array.isArray(parsed.data)) {
                    setCallbacks(parsed.data);
                    setCallbacksFetchError(null);
                }
            }
        } catch {
            // unreadable cache: the fetch below fills the board
        }
    }, [filterKey]);

    useEffect(() => {
        fetch("/api/sdr/missions")
            .then((res) => res.json())
            .then((json) => setMissions(json.success && Array.isArray(json.data) ? json.data : []))
            .catch(() => {
                setMissions([]);
                showError("Les missions n'ont pas pu être chargées", "Le filtre Mission est vide. Rechargez la page pour réessayer.");
            });
    }, [showError]);

    useEffect(() => {
        fetch("/api/sdr/lists")
            .then((res) => res.json())
            .then((json) => setLists(json.success && Array.isArray(json.data) ? json.data : []))
            .catch(() => {
                setLists([]);
                showError("Les listes n'ont pas pu être chargées", "Le filtre Liste est vide. Rechargez la page pour réessayer.");
            });
    }, [showError]);

    useEffect(() => {
        fetchCallbacks();
        return () => fetchCallbacksAbortRef.current?.abort();
    }, [fetchCallbacks]);

    // Refresh every 2 min while visible, and when the tab comes back after that long.
    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            if (Date.now() - lastFetchRef.current < REFETCH_INTERVAL_MS - 1000) return;
            void fetchCallbacks();
        };
        const id = window.setInterval(refresh, REFETCH_INTERVAL_MS);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            window.clearInterval(id);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [fetchCallbacks]);

    // ---------- filters ----------
    const setMission = (v: string) => {
        setSelectedMissionId(v || undefined);
        localStorage.setItem(MISSION_STORAGE_KEY, v || "");
        if (v) {
            setSelectedListId(undefined);
            localStorage.removeItem(LIST_STORAGE_KEY);
        }
    };

    const setList = (v: string) => {
        setSelectedListId(v || undefined);
        if (v) localStorage.setItem(LIST_STORAGE_KEY, v);
        else localStorage.removeItem(LIST_STORAGE_KEY);
    };

    const clearFilters = () => {
        setSelectedMissionId(undefined);
        setSelectedListId(undefined);
        setDateFrom("");
        setDateTo("");
        localStorage.removeItem(MISSION_STORAGE_KEY);
        localStorage.removeItem(LIST_STORAGE_KEY);
    };

    const listOptions = useMemo(
        () => (lists ?? []).filter((l) => !selectedMissionId || l.mission.id === selectedMissionId),
        [lists, selectedMissionId],
    );

    // A stored mission or list that is no longer offered would filter silently: drop it.
    useEffect(() => {
        if (missions && selectedMissionId && !missions.some((m) => m.id === selectedMissionId)) {
            setSelectedMissionId(undefined);
            localStorage.removeItem(MISSION_STORAGE_KEY);
        }
    }, [missions, selectedMissionId]);
    useEffect(() => {
        if (lists && selectedListId && !listOptions.some((l) => l.id === selectedListId)) {
            setSelectedListId(undefined);
            localStorage.removeItem(LIST_STORAGE_KEY);
        }
    }, [lists, listOptions, selectedListId]);

    const asCallback = (cb: BoardCallback) => cb as Callback;
    const outcomeName = outcomeCallback ? nameOf(outcomeCallback) : "";
    const rescheduleName = rescheduleCallback ? nameOf(rescheduleCallback) : "";

    return (
        <div className="animate-fade-in">
            <EmailOpensBand
                onOpen={(r) => {
                    setUnifiedDrawerInitialResult(undefined);
                    setUnifiedDrawerContactId(r.contact.id);
                    setUnifiedDrawerCompanyId(r.company?.id ?? "");
                    setUnifiedDrawerMissionId(r.mission?.id);
                    setUnifiedDrawerMissionName(r.mission?.name);
                    setUnifiedDrawerOpen(!!r.company?.id);
                }}
                onDial={(e, r) =>
                    onTelClick(e, {
                        phone: r.contact.phone || r.company?.phone || "",
                        contactId: r.contact.id,
                        companyId: r.company?.id ?? null,
                        label: `${r.contact.firstName ?? ""} ${r.contact.lastName ?? ""}`.trim() || r.company?.name || null,
                        sublabel: r.company?.name ?? null,
                    })
                }
            />
            <CallbacksBoard
                callbacks={callbacks}
                totalCount={totalCount}
                loading={isLoading && callbacks.length === 0}
                error={callbacksFetchError}
                retrying={isLoading}
                onRetry={() => {
                    setCallbacksFetchError(null);
                    fetchCallbacks();
                }}
                missions={(missions ?? []).map((m) => ({ id: m.id, name: m.name }))}
                missionId={selectedMissionId}
                onMission={setMission}
                lists={listOptions.map((l) => ({ id: l.id, name: l.name }))}
                listId={selectedListId}
                onList={setList}
                dateFrom={dateFrom}
                dateTo={dateTo}
                onDateFrom={setDateFrom}
                onDateTo={setDateTo}
                showOthers={showOthers}
                onShowOthers={setShowOthers}
                onOpen={(cb) => openDrawerForCallback(asCallback(cb))}
                onDial={(e, cb) => onTelClick(e, callbackDialTarget(asCallback(cb)))}
                onMeeting={(cb) => openMeeting(asCallback(cb))}
                onInterested={(cb) => openInterested(asCallback(cb))}
                onNoAnswer={(cb) => markNoAnswer(asCallback(cb))}
                onReschedule={(cb) => openReschedule(asCallback(cb))}
                onStats={(shown) => {
                    setStatsNow(new Date());
                    setStatsRows(shown.map(asCallback));
                }}
                onClearFilters={clearFilters}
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
                    onActionRecorded={() => {
                        refreshRailBadge();
                        void queryClient.invalidateQueries({ queryKey: EMAIL_OPENS_QUERY_KEY });
                        void fetchCallbacks();
                    }}
                />
            )}

            {/* Stats modal: the rows the board shows, grouped like the board */}
            <Modal
                isOpen={!!statsRows}
                onClose={() => setStatsRows(null)}
                title="Statistiques des rappels"
                description="Les rappels affichés sur le tableau, avec ses filtres et sa recherche."
                size="xl"
            >
                {statsRows && (
                    <CallbacksStatsModalBody
                        callbacks={statsRows}
                        now={statsNow}
                        onOpen={(cb) => {
                            setStatsRows(null);
                            openDrawerForCallback(cb);
                        }}
                    />
                )}
            </Modal>

            {/* « Intéressé » needs a note */}
            <Modal
                isOpen={!!outcomeCallback}
                onClose={closeOutcome}
                title={`Résultat du rappel : ${ACTION_RESULT_LABELS.INTERESTED}`}
                description={outcomeName}
                size="sm"
            >
                {outcomeCallback && (
                    <form
                        noValidate
                        onSubmit={(e) => {
                            e.preventDefault();
                            void submitOutcome();
                        }}
                    >
                        <Textarea
                            label="Note"
                            required
                            value={outcomeNote}
                            onChange={(e) => {
                                setOutcomeNote(e.target.value);
                                if (outcomeError) setOutcomeError(null);
                            }}
                            hint="Ce qui intéresse le prospect et la suite prévue."
                            error={outcomeError ?? undefined}
                            placeholder="Ex : intéressé par la démo, rappeler jeudi"
                            rows={3}
                            maxLength={500}
                            showCount
                        />
                        <ModalFooter>
                            <Button type="button" variant="ghost" onClick={closeOutcome}>
                                Fermer
                            </Button>
                            <Button type="submit" variant="primary" disabled={outcomeSubmitting} isLoading={outcomeSubmitting}>
                                Enregistrer
                            </Button>
                        </ModalFooter>
                    </form>
                )}
            </Modal>

            <RescheduleMeetingModal
                isOpen={!!rescheduleCallback}
                title="Reprogrammer le rappel"
                description={rescheduleName ? `Rappel de ${rescheduleName}` : undefined}
                context={
                    rescheduleCallback ? (
                        <div className="space-y-1 text-[14px] text-ink-2">
                            {rescheduleCallback.mission?.name && <p>Mission : {rescheduleCallback.mission.name}</p>}
                            {rescheduleCallback.sdr?.name && <p>SDR : {rescheduleCallback.sdr.name}</p>}
                            {rescheduleCallback.callbackDate && (
                                <p className="tabular-nums">Prévu le {formatCallbackDateTime(rescheduleCallback.callbackDate)}</p>
                            )}
                            {rescheduleCallback.note && (
                                <p className="border-l-2 border-line pl-2 italic text-ink-3">« {rescheduleCallback.note} »</p>
                            )}
                        </div>
                    ) : null
                }
                showShortcuts
                dateValue={rescheduleDateValue}
                onDateChange={setRescheduleDateValue}
                submitting={rescheduleSubmitting}
                onClose={() => setRescheduleCallback(null)}
                onConfirm={submitReschedule}
            />
        </div>
    );
}
