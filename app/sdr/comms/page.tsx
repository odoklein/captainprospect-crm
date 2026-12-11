"use client";

import { Suspense, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useSession } from "next-auth/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { useCommsRealtime } from "@/hooks/useCommsRealtime";
import { Button, EmptyState, LoadError, useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import type { CommsRealtimePayload } from "@/lib/comms/events";
import {
    MessageSquare,
    Plus,
    Search,
    RefreshCw,
    Target,
    Building2,
    FileText,
    Users,
    MessageCircle,
    Megaphone,
    Mail,
    PanelLeftClose,
    PanelLeft,
    Loader2,
} from "@/components/icons";
import { CommsPageHeader } from "@/components/comms/CommsPageHeader";
import { ThreadList } from "@/components/comms/ThreadList";
import { ThreadView } from "@/components/comms/ThreadView";
import { NewThreadModal } from "@/components/comms/NewThreadModal";
import { SearchPanel } from "@/components/comms/SearchPanel";
import type {
    CommsThreadListItem,
    CommsThreadView,
    CommsMessageView,
    CommsInboxStats,
    CommsChannelType,
    CommsThreadStatus,
    CreateThreadRequest,
} from "@/lib/comms/types";

function getInitials(name: string): string {
    return name.trim().split(/\s+/).map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "?";
}
function buildOptimisticMessage(tempId: string, content: string, currentUserId: string, currentUserName: string, currentUserRole: string): CommsMessageView {
    return {
        id: tempId, threadId: "", type: "TEXT", content,
        author: { id: currentUserId, name: currentUserName, role: currentUserRole, initials: getInitials(currentUserName) },
        mentions: [], attachments: [], readBy: [], reactions: [], isEdited: false, isDeleted: false, isOwnMessage: true,
        createdAt: new Date().toISOString(), isOptimistic: true,
    };
}
function buildMessageFromPayload(payload: CommsRealtimePayload, threadId: string, currentUserId: string): CommsMessageView | null {
    if (payload.type !== "message_created" || !payload.messageId || !payload.content || !payload.createdAt) return null;
    const authorId = payload.userId ?? "";
    const authorName = payload.userName ?? "Utilisateur";
    return {
        id: payload.messageId, threadId, type: "TEXT", content: payload.content,
        author: { id: authorId, name: authorName, role: "", initials: getInitials(authorName) },
        mentions: [], attachments: [], readBy: [], reactions: [], isEdited: false, isDeleted: false,
        isOwnMessage: authorId === currentUserId, createdAt: payload.createdAt,
    };
}

// ============================================
// FILTER OPTIONS
// ============================================

const FILTER_OPTIONS: {
    type: CommsChannelType | "all";
    label: string;
    icon: typeof Target;
}[] = [
    { type: "all", label: "Toutes", icon: MessageSquare },
    { type: "MISSION", label: "Missions", icon: Target },
    { type: "CLIENT", label: "Clients", icon: Building2 },
    { type: "CAMPAIGN", label: "Campagnes", icon: FileText },
    { type: "GROUP", label: "Groupes", icon: Users },
    { type: "DIRECT", label: "Directs", icon: MessageCircle },
    { type: "BROADCAST", label: "Annonces", icon: Megaphone },
];

const CHANNEL_TYPES = FILTER_OPTIONS.map((o) => o.type).filter((t): t is CommsChannelType => t !== "all");

function isChannelType(v: string | null): v is CommsChannelType {
    return !!v && (CHANNEL_TYPES as string[]).includes(v);
}

const ICON_BUTTON = cn(
    "inline-flex size-9 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96] disabled:opacity-50",
    FOCUS_RING,
);
const PANEL = "rounded-card border border-transparent bg-surface shadow-edge overflow-hidden flex-1 min-h-0 flex flex-col";
const CLEAR_FILTERS = { canal: null, q: null };

// ============================================
// CUSTOM HOOK FOR DEBOUNCED VALUE
// ============================================

function useDebounce<T>(value: T, delay: number): T {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);

        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);

    return debouncedValue;
}

// ============================================
// PAGE: « Équipe », the SDR's discussions with the team (managers, missions).
// Filters (channel type, search) live in the URL.
// ============================================

export default function SDRCommsPage() {
    // useSearchParams needs a Suspense boundary.
    return (
        <Suspense fallback={null}>
            <SDRCommsView />
        </Suspense>
    );
}

function SDRCommsView() {
    const { data: session } = useSession();
    const { error: showError, success } = useToast();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const [threads, setThreads] = useState<CommsThreadListItem[]>([]);
    const [selectedThread, setSelectedThread] = useState<CommsThreadView | null>(null);
    const [stats, setStats] = useState<CommsInboxStats | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [listFailed, setListFailed] = useState(false);
    const [isLoadingThread, setIsLoadingThread] = useState(false);
    /** Id of the discussion that did not load, to offer « Réessayer ». */
    const [threadFailed, setThreadFailed] = useState<string | null>(null);
    const [showNewThreadModal, setShowNewThreadModal] = useState(false);
    const [showSearchPanel, setShowSearchPanel] = useState(false);
    const [isListCollapsed, setIsListCollapsed] = useState(false);
    const [focusMode, setFocusMode] = useState(false);
    /** Channel types the SDR actually has discussions in (from the unfiltered list). */
    const [availableTypes, setAvailableTypes] = useState<Set<CommsChannelType> | null>(null);

    // Filters, kept in the URL: ?canal=MISSION&q=…
    const canalParam = searchParams.get("canal");
    const typeFilter: CommsChannelType | undefined = isChannelType(canalParam) ? canalParam : undefined;
    const urlSearch = searchParams.get("q") ?? "";
    const [searchQuery, setSearchQuery] = useState(urlSearch);
    const debouncedSearchQuery = useDebounce(searchQuery.trim(), 400);
    const setParams = useCallback(
        (updates: Record<string, string | null>) => {
            const next = new URLSearchParams(searchParams.toString());
            for (const [k, v] of Object.entries(updates)) {
                if (v) next.set(k, v);
                else next.delete(k);
            }
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [router, pathname, searchParams],
    );
    useEffect(() => {
        if (debouncedSearchQuery !== urlSearch) setParams({ q: debouncedSearchQuery || null });
        // Only the typed text drives this; a URL change (back button) is read directly.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearchQuery]);

    const clearFilters = () => {
        setSearchQuery("");
        setParams(CLEAR_FILTERS);
    };

    const selectedThreadIdRef = useRef<string | null>(null);
    selectedThreadIdRef.current = selectedThread?.id ?? null;

    // Typing indicators per thread - support multiple users
    const [typingByThread, setTypingByThread] = useState<Record<string, string[]>>({});
    const typingTimeoutRef = useRef<Record<string, Record<string, ReturnType<typeof setTimeout>>>>({});

    // Fetch threads. A failure shows an error with « Réessayer », never an empty list.
    const fetchThreads = useCallback(async (refresh = false) => {
        if (refresh) setIsRefreshing(true);
        else setIsLoading(true);

        try {
            const params = new URLSearchParams();
            if (typeFilter) params.set("type", typeFilter);
            if (urlSearch) params.set("search", urlSearch);

            const res = await fetch(`/api/comms/threads?${params}`);
            if (!res.ok) throw new Error(`threads ${res.status}`);
            const data = await res.json();
            const list: CommsThreadListItem[] = data.threads || [];
            setThreads(list);
            setListFailed(false);
            if (!typeFilter && !urlSearch) setAvailableTypes(new Set(list.map((t) => t.channelType)));
        } catch (fetchError) {
            console.error("Error fetching threads:", fetchError);
            setListFailed(true);
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, [typeFilter, urlSearch]);

    // Fetch stats
    const fetchStats = useCallback(async () => {
        try {
            const res = await fetch("/api/comms/inbox/stats");
            if (res.ok) {
                const data = await res.json();
                setStats(data);
            }
        } catch (statsError) {
            console.error("Error fetching stats:", statsError);
        }
    }, []);

    // Fetch thread details. A failure shows an error with « Réessayer » in the pane.
    const fetchThreadDetails = useCallback(async (threadId: string) => {
        setIsLoadingThread(true);
        setThreadFailed(null);
        try {
            const res = await fetch(`/api/comms/threads/${threadId}`);
            if (!res.ok) throw new Error(`thread ${res.status}`);
            const data = await res.json();
            setSelectedThread(data);
        } catch (threadError) {
            console.error("Error fetching thread:", threadError);
            setSelectedThread(null);
            setThreadFailed(threadId);
        } finally {
            setIsLoadingThread(false);
        }
    }, []);

    const statsRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const debouncedFetchStats = useCallback(() => {
        if (statsRefreshRef.current) clearTimeout(statsRefreshRef.current);
        statsRefreshRef.current = setTimeout(() => { statsRefreshRef.current = null; void fetchStats(); }, 500);
    }, [fetchStats]);

    const handleRealtimeEvent = useCallback(
        (payload: CommsRealtimePayload) => {
            let tid = payload.threadId;
            if (!tid && (payload.type === "typing_start" || payload.type === "typing_stop") && payload.userId && selectedThread?.participants?.some((p) => p.userId === payload.userId)) {
                tid = selectedThread.id;
            }
            const userName = payload.userName;

            if (payload.type === "typing_start" && tid && userName) {
                if (!typingTimeoutRef.current[tid]) typingTimeoutRef.current[tid] = {};
                if (typingTimeoutRef.current[tid][userName]) clearTimeout(typingTimeoutRef.current[tid][userName]);
                setTypingByThread((prev) => {
                    const current = prev[tid] || [];
                    if (!current.includes(userName)) return { ...prev, [tid]: [...current, userName] };
                    return prev;
                });
                typingTimeoutRef.current[tid][userName] = setTimeout(() => {
                    setTypingByThread((prev) => ({ ...prev, [tid]: (prev[tid] || []).filter(n => n !== userName) }));
                    delete typingTimeoutRef.current[tid][userName];
                }, 5000);
            } else if (payload.type === "typing_stop" && tid && userName) {
                setTypingByThread((prev) => ({ ...prev, [tid]: (prev[tid] || []).filter(n => n !== userName) }));
                if (typingTimeoutRef.current[tid]?.[userName]) {
                    clearTimeout(typingTimeoutRef.current[tid][userName]);
                    delete typingTimeoutRef.current[tid][userName];
                }
            }

            if (!tid) return;
            const currentUserId = session?.user?.id ?? "";

            switch (payload.type) {
                case "message_created": {
                    const msg = buildMessageFromPayload(payload, tid, currentUserId);
                    if (msg) {
                        setSelectedThread((prev) => {
                            if (prev?.id !== tid) return prev;
                            if (prev.messages.some((m) => m.id === msg.id)) return prev;
                            return { ...prev, messages: [...prev.messages, msg] };
                        });
                        setThreads((prev) =>
                            prev.map((t) =>
                                t.id === tid
                                    ? { ...t, lastMessage: { content: payload.content ?? msg.content, authorName: payload.userName ?? msg.author.name, createdAt: payload.createdAt ?? msg.createdAt } }
                                    : t
                            )
                        );
                    }
                    debouncedFetchStats();
                    return;
                }
                case "message_updated":
                    setSelectedThread((prev) => {
                        if (!prev || prev.id !== tid || !payload.messageId) return prev;
                        return { ...prev, messages: prev.messages.map((m) => (m.id === payload.messageId ? { ...m, content: payload.content ?? m.content } : m)) };
                    });
                    debouncedFetchStats();
                    return;
                case "message_deleted":
                    setSelectedThread((prev) => (!prev || prev.id !== tid || !payload.messageId ? prev : { ...prev, messages: prev.messages.filter((m) => m.id !== payload.messageId) }));
                    debouncedFetchStats();
                    return;
                case "thread_status_updated":
                    if (payload.status) {
                        setSelectedThread((prev) => (prev?.id === tid ? { ...prev, status: payload.status as CommsThreadStatus } : prev));
                        setThreads((prev) => prev.map((t) => (t.id === tid ? { ...t, status: payload.status as CommsThreadStatus } : t)));
                    }
                    debouncedFetchStats();
                    return;
                default:
                    break;
            }
        },
        [session?.user?.id, debouncedFetchStats, selectedThread]
    );

    const getRecipientIdsForThread = useCallback(
        (threadId: string) => {
            if (selectedThread?.id !== threadId) return [];
            return selectedThread.participants
                .filter((p) => p.userId !== session?.user?.id)
                .map((p) => p.userId);
        },
        [selectedThread?.id, selectedThread?.participants, session?.user?.id]
    );

    const {
        onlineUsers,
        startTyping,
        stopTyping,
    } = useCommsRealtime({
        enabled: !!session?.user?.id,
        userId: session?.user?.id,
        onEvent: handleRealtimeEvent,
        getRecipientIdsForThread,
    });

    const handleTyping = useCallback((isTyping: boolean) => {
        if (!session?.user?.name || !selectedThread?.id) return;
        if (isTyping) startTyping(selectedThread.id, session.user.name);
        else stopTyping(selectedThread.id, session.user.name);
    }, [selectedThread?.id, session?.user?.name, startTyping, stopTyping]);

    const isRecipientOnline = useMemo(() => {
        if (!selectedThread) return false;
        return selectedThread.participants.some(
            (p) => p.userId !== session?.user?.id && onlineUsers.has(p.userId)
        );
    }, [selectedThread, session?.user?.id, onlineUsers]);

    // Initial load, and again when a filter changes
    useEffect(() => {
        void fetchThreads();
    }, [fetchThreads]);
    useEffect(() => {
        void fetchStats();
    }, [fetchStats]);

    const handleSelectThread = useCallback((thread: CommsThreadListItem) => {
        const minimalThread: CommsThreadView = { ...thread, participants: [], messages: [] };
        setSelectedThread(minimalThread);
        setThreadFailed(null);
        setIsLoadingThread(true);
        fetch(`/api/comms/threads/${thread.id}`)
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed"))))
            .then((data: CommsThreadView) => setSelectedThread((prev) => (prev?.id === thread.id ? data : prev)))
            .catch(() => {
                setSelectedThread((prev) => (prev?.id === thread.id ? null : prev));
                setThreadFailed(thread.id);
            })
            .finally(() => setIsLoadingThread(false));
    }, []);

    // Handle close thread panel
    const handleCloseThread = () => {
        setSelectedThread(null);
        void fetchThreads(true);
    };

    const handleStatusChange = useCallback(
        async (status: CommsThreadStatus) => {
            const thread = selectedThread;
            if (!thread) return;
            const rollback = () => {
                setSelectedThread((prev) => (prev?.id === thread.id ? { ...prev, status: thread.status } : prev));
                setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, status: thread.status } : t)));
                showError(
                    status === "RESOLVED" ? "Discussion non résolue" : "Discussion non archivée",
                    "Vérifiez votre connexion, puis réessayez.",
                );
            };
            setSelectedThread((prev) => (prev?.id === thread.id ? { ...prev, status } : prev));
            setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, status } : t)));
            try {
                const res = await fetch(`/api/comms/threads/${thread.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status }),
                });
                if (res.ok) {
                    success(status === "RESOLVED" ? "Discussion résolue" : "Discussion archivée");
                    void fetchStats();
                } else {
                    rollback();
                }
            } catch {
                rollback();
            }
        },
        [selectedThread, success, showError, fetchStats]
    );

    const handleSendMessage = useCallback(
        async (content: string, opts?: { mentionIds?: string[]; files?: File[] }) => {
            const thread = selectedThread;
            if (!thread || !session?.user?.id) return;
            const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const optimisticMsg = buildOptimisticMessage(
                tempId, content, session.user.id, session.user.name ?? "Vous", (session.user as { role?: string }).role ?? ""
            );
            optimisticMsg.threadId = thread.id;
            setSelectedThread((prev) => (prev?.id === thread.id ? { ...prev, messages: [...prev.messages, optimisticMsg] } : prev));

            try {
                const hasFiles = !!opts?.files?.length;
                const res = hasFiles
                    ? await fetch(`/api/comms/threads/${thread.id}/messages`, {
                        method: "POST",
                        body: (() => {
                            const form = new FormData();
                            form.set("content", content);
                            if (opts?.mentionIds?.length) form.set("mentionIds", JSON.stringify(opts.mentionIds));
                            opts?.files?.forEach((f) => form.append("files", f));
                            return form;
                        })(),
                    })
                    : await fetch(`/api/comms/threads/${thread.id}/messages`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ content, mentionIds: opts?.mentionIds ?? [] }),
                    });
                const json = await res.json().catch(() => ({}));

                if (res.ok && json.id) {
                    setSelectedThread((prev) => {
                        if (!prev || prev.id !== thread.id) return prev;
                        return { ...prev, messages: prev.messages.map((m) => (m.id === tempId ? { ...m, id: json.id, createdAt: json.createdAt ?? new Date().toISOString(), isOptimistic: undefined } : m)) };
                    });
                    void fetchStats();
                } else {
                    setSelectedThread((prev) => (prev?.id === thread.id ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) } : prev));
                    showError("Message non envoyé", json?.error ?? "Vérifiez votre connexion, puis renvoyez-le.");
                }
            } catch {
                setSelectedThread((prev) => (prev?.id === thread.id ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) } : prev));
                showError("Message non envoyé", "Vérifiez votre connexion, puis renvoyez-le.");
            }
        },
        [selectedThread, session?.user, showError, fetchStats]
    );

    // Handle create thread
    const handleCreateThread = async (request: CreateThreadRequest) => {
        try {
            const res = await fetch("/api/comms/threads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(request),
            });

            if (res.ok) {
                const { id } = await res.json();
                success("Discussion créée");
                void fetchThreads(true);
                void fetchStats();
                void fetchThreadDetails(id);
            } else {
                showError("Discussion non créée", "Vérifiez les destinataires, puis réessayez.");
            }
        } catch (createError) {
            console.error("Error creating thread:", createError);
            showError("Discussion non créée", "Vérifiez votre connexion, puis réessayez.");
        }
    };

    const totalUnread = stats?.totalUnread || 0;
    const filtered = !!typeFilter || !!urlSearch;
    // Only the kinds of discussion the SDR has (and always the one selected).
    const filterOptions = FILTER_OPTIONS.filter(
        (opt) =>
            opt.type === "all" ||
            !availableTypes ||
            availableTypes.has(opt.type) ||
            opt.type === typeFilter ||
            (stats?.unreadByType[opt.type] ?? 0) > 0,
    );

    // Format typing indicator text
    const getTypingText = (threadId: string) => {
        const users = typingByThread[threadId] || [];
        if (users.length === 0) return undefined;
        if (users.length === 1) return users[0];
        if (users.length === 2) return `${users[0]} et ${users[1]}`;
        return `${users[0]} et ${users.length - 1} autres`;
    };

    const liveMessage = isLoading
        ? "Chargement des discussions"
        : listFailed
          ? ""
          : `${threads.length} discussion${threads.length > 1 ? "s" : ""}${filtered ? " pour ce filtre" : ""}`;

    return (
        <div className="flex h-full min-h-[480px] flex-col">
            {!focusMode && (
                <div className="shrink-0">
                    <CommsPageHeader
                        title="Équipe"
                        subtitle="Vos discussions avec l'équipe et les missions"
                        collapsible={false}
                        actions={
                            <>
                                <button
                                    type="button"
                                    onClick={() => void fetchThreads(true)}
                                    disabled={isRefreshing}
                                    aria-label="Actualiser les discussions"
                                    className={ICON_BUTTON}
                                >
                                    <RefreshCw className={cn("size-4", isRefreshing && "animate-spin motion-reduce:animate-none")} absoluteStrokeWidth aria-hidden />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowSearchPanel(true)}
                                    aria-label="Rechercher dans les messages"
                                    className={ICON_BUTTON}
                                >
                                    <Search className="size-4" absoluteStrokeWidth aria-hidden />
                                </button>
                                <Button size="sm" onClick={() => setShowNewThreadModal(true)} className="active:scale-[0.96]">
                                    <Plus className="size-4" absoluteStrokeWidth aria-hidden />
                                    Nouveau message
                                </Button>
                            </>
                        }
                    />
                </div>
            )}

            {/* Fills the height left; in focus mode the list is hidden and the chat takes the width */}
            <div className={cn("flex-1 min-h-0 flex flex-col", focusMode ? "mt-0" : "mt-4")}>
                <div className="grid grid-cols-12 gap-4 flex-1 min-h-0">
                    {/* Thread list */}
                    <div className={cn("flex flex-col min-h-0", focusMode ? "hidden" : isListCollapsed ? "col-span-1" : "col-span-4")}>
                        <section className={PANEL} aria-label="Discussions">
                            <div className={cn("border-b border-line-subtle p-4", isListCollapsed && "p-2 flex items-center justify-center")}>
                                {!isListCollapsed ? (
                                    <>
                                        <div className="mb-3 flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <h2 className="text-[16px] font-semibold text-ink">Discussions</h2>
                                                {totalUnread > 0 && (
                                                    <span className="rounded-full bg-primary-600 px-2 py-0.5 text-[12px] font-medium tabular-nums text-white">
                                                        {totalUnread}
                                                        <span className="sr-only"> non lus</span>
                                                    </span>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setIsListCollapsed(true)}
                                                aria-label="Réduire la liste des discussions"
                                                className={cn(ICON_BUTTON, "size-8")}
                                            >
                                                <PanelLeftClose className="size-4" absoluteStrokeWidth aria-hidden />
                                            </button>
                                        </div>

                                        {/* Search */}
                                        <div className="relative mb-3">
                                            <label htmlFor="comms-list-search" className="sr-only">
                                                Filtrer les discussions
                                            </label>
                                            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" absoluteStrokeWidth aria-hidden />
                                            <input
                                                id="comms-list-search"
                                                type="search"
                                                value={searchQuery}
                                                onChange={(e) => setSearchQuery(e.target.value)}
                                                placeholder="Filtrer les discussions"
                                                className={cn("h-9 w-full rounded-control border border-transparent bg-surface-2 pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-4 transition-colors hover:bg-surface-3", FOCUS_RING)}
                                            />
                                        </div>

                                        {/* Filter pills */}
                                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type de discussion">
                                            {filterOptions.map((opt) => {
                                                const on = opt.type === "all" ? !typeFilter : typeFilter === opt.type;
                                                const unread = opt.type !== "all" ? stats?.unreadByType[opt.type] ?? 0 : 0;
                                                return (
                                                    <button
                                                        key={opt.type}
                                                        type="button"
                                                        aria-pressed={on}
                                                        onClick={() => setParams({ canal: opt.type === "all" ? null : opt.type })}
                                                        className={cn(
                                                            "flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium transition-colors active:scale-[0.96]",
                                                            FOCUS_RING,
                                                            on ? "bg-ink text-surface" : "text-ink-2 hover:bg-surface-3",
                                                        )}
                                                    >
                                                        <opt.icon className="size-3.5" absoluteStrokeWidth aria-hidden />
                                                        {opt.label}
                                                        {unread > 0 && (
                                                            <span className={cn("rounded-full px-1.5 text-[12px] tabular-nums", on ? "bg-surface/20" : "bg-primary-600 text-white")}>
                                                                {unread}
                                                                <span className="sr-only"> non lus</span>
                                                            </span>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Active filter indicator */}
                                        {filtered && (
                                            <div className="mt-3 flex items-center justify-between">
                                                <span className="text-[12px] tabular-nums text-ink-3">
                                                    {threads.length} résultat{threads.length > 1 ? "s" : ""}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={clearFilters}
                                                    className={cn("rounded-[6px] text-[12px] font-medium text-link underline-offset-2 hover:underline", FOCUS_RING)}
                                                >
                                                    Effacer les filtres
                                                </button>
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <div className="flex flex-col items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setIsListCollapsed(false)}
                                            aria-label="Afficher la liste des discussions"
                                            className={ICON_BUTTON}
                                        >
                                            <PanelLeft className="size-5" absoluteStrokeWidth aria-hidden />
                                        </button>
                                        {totalUnread > 0 && (
                                            <span className="rounded-full bg-primary-600 px-2 py-0.5 text-[12px] font-medium tabular-nums text-white">
                                                {totalUnread}
                                                <span className="sr-only"> non lus</span>
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>

                            <p role="status" className="sr-only">
                                {liveMessage}
                            </p>

                            <div className={cn("flex-1 overflow-y-auto", isListCollapsed && "hidden")}>
                                {isLoading ? (
                                    <div className="space-y-2 p-4" aria-hidden>
                                        {[1, 2, 3, 4, 5].map((i) => (
                                            <div key={i} className="h-20 animate-pulse rounded-panel bg-surface-2 motion-reduce:animate-none" />
                                        ))}
                                    </div>
                                ) : listFailed ? (
                                    <LoadError what="vos discussions" variant="inline" onRetry={() => void fetchThreads(true)} retrying={isRefreshing} />
                                ) : threads.length === 0 ? (
                                    <EmptyState
                                        variant="inline"
                                        icon={MessageSquare}
                                        className="py-10"
                                        title={filtered ? "Aucune discussion pour ce filtre" : "Aucune discussion"}
                                        description={filtered ? "Effacez les filtres pour revoir toutes vos discussions." : "Écrivez à un manager ou à votre équipe avec « Nouveau message »."}
                                        action={
                                            filtered ? (
                                                <Button variant="secondary" size="sm" onClick={clearFilters}>
                                                    Effacer les filtres
                                                </Button>
                                            ) : (
                                                <Button size="sm" onClick={() => setShowNewThreadModal(true)}>
                                                    <Plus className="size-4" absoluteStrokeWidth aria-hidden />
                                                    Nouveau message
                                                </Button>
                                            )
                                        }
                                    />
                                ) : (
                                    <ThreadList
                                        threads={threads}
                                        selectedId={selectedThread?.id}
                                        onSelect={handleSelectThread}
                                        currentUserId={session?.user?.id}
                                    />
                                )}
                            </div>
                        </section>
                    </div>

                    {/* Thread view: full width in focus mode */}
                    <div className={cn("flex flex-col min-h-0", focusMode ? "col-span-12" : isListCollapsed ? "col-span-11" : "col-span-8")}>
                        <section className={PANEL} aria-label="Discussion ouverte">
                            {isLoadingThread && !selectedThread?.messages.length ? (
                                <div className="flex h-full items-center justify-center" role="status">
                                    <div className="flex flex-col items-center gap-3">
                                        <Loader2 className="size-6 animate-spin text-ink-3 motion-reduce:animate-none" absoluteStrokeWidth aria-hidden />
                                        <p className="text-[13px] text-ink-3">Chargement de la discussion</p>
                                    </div>
                                </div>
                            ) : threadFailed ? (
                                <div className="flex h-full items-center justify-center">
                                    <LoadError what="cette discussion" variant="inline" onRetry={() => void fetchThreadDetails(threadFailed)} retrying={isLoadingThread} />
                                </div>
                            ) : selectedThread ? (
                                <ThreadView
                                    thread={selectedThread}
                                    onClose={handleCloseThread}
                                    onStatusChange={handleStatusChange}
                                    onSendMessage={handleSendMessage}
                                    onReactionToggle={async () => {
                                        await fetchThreadDetails(selectedThread.id);
                                    }}
                                    currentUserId={session?.user?.id || ""}
                                    typingUserName={getTypingText(selectedThread.id)}
                                    focusMode={focusMode}
                                    onFocusModeChange={setFocusMode}
                                    isRecipientOnline={isRecipientOnline}
                                    onTyping={handleTyping}
                                />
                            ) : (
                                <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                                    <span className="mb-4 flex size-12 items-center justify-center rounded-panel bg-surface-2 text-ink-3" aria-hidden>
                                        <Mail className="size-6" absoluteStrokeWidth />
                                    </span>
                                    <h3 className="text-[16px] font-semibold text-ink">Choisissez une discussion</h3>
                                    <p className="mt-1 max-w-sm text-[13px] text-ink-3">
                                        Ouvrez une discussion dans la liste, ou écrivez à l&apos;équipe avec « Nouveau message ».
                                    </p>
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </div>

            <NewThreadModal
                isOpen={showNewThreadModal}
                onClose={() => setShowNewThreadModal(false)}
                onSubmit={handleCreateThread}
                userRole={session?.user?.role || ""}
            />

            <SearchPanel
                isOpen={showSearchPanel}
                onClose={() => setShowSearchPanel(false)}
                onResultClick={(threadId) => {
                    void fetchThreadDetails(threadId);
                    setShowSearchPanel(false);
                }}
            />
        </div>
    );
}
