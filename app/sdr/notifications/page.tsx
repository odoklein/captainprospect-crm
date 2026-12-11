"use client";

// ============================================
// NOTIFICATIONS — the SDR's alerts, newest first, loaded by pages of 30.
// Every figure (non lues, aujourd'hui, total) comes from the server, so the page
// and the bell always say the same thing. Filters live in the URL.
// ============================================

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import {
    AlertTriangle,
    Bell,
    Check,
    CheckCheck,
    CheckCircle2,
    ChevronRight,
    Info,
    RefreshCw,
    Search,
    Trash2,
    X,
    XCircle,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button, Checkbox, EmptyState, LoadError, useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/components/ui/NotificationBell";

// ============================================
// TYPES
// ============================================

type NotificationType = "info" | "success" | "warning" | "error";

interface Notification {
    id: string;
    title: string;
    message: string;
    type: NotificationType;
    link: string | null;
    isRead: boolean;
    createdAt: string;
}

interface NotificationsPage {
    notifications: Notification[];
    unreadCount: number;
    total: number;
    todayCount: number;
    matching: number;
    nextCursor: string | null;
}

type FilterType = "all" | "unread" | NotificationType;

const PAGE_SIZE = 30;
/** A deleted notification can be restored for this long before the request is sent. */
const UNDO_MS = 6000;

const FILTER_OPTIONS: { value: FilterType; label: string }[] = [
    { value: "all", label: "Toutes" },
    { value: "unread", label: "Non lues" },
    { value: "info", label: "Informations" },
    { value: "success", label: "Succès" },
    { value: "warning", label: "Alertes" },
    { value: "error", label: "Erreurs" },
];

const TYPE_CONFIG: Record<NotificationType, { icon: typeof Info; label: string; tile: string }> = {
    success: { icon: CheckCircle2, label: "Succès", tile: "bg-success-soft text-success-ink" },
    warning: { icon: AlertTriangle, label: "Alerte", tile: "bg-warning-soft text-warning-ink" },
    error: { icon: XCircle, label: "Erreur", tile: "bg-danger-soft text-danger-ink" },
    info: { icon: Info, label: "Information", tile: "bg-info-soft text-info-ink" },
};

function isFilter(v: string | null): v is FilterType {
    return !!v && FILTER_OPTIONS.some((o) => o.value === v);
}

function formatDate(dateString: string): string {
    const date = new Date(dateString);
    const diffMs = Date.now() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return "À l'instant";
    if (diffMins < 60) return `Il y a ${diffMins} min`;
    if (diffHours < 24) return `Il y a ${diffHours} h`;
    if (diffDays < 7) return `Il y a ${diffDays} j`;
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "Europe/Paris" });
}

function plural(n: number, one: string, many: string): string {
    return `${n} ${n > 1 ? many : one}`;
}

function announceChange() {
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
}

// ============================================
// NOTIFICATION ROW
// ============================================

function NotificationRow({
    notification,
    isSelected,
    onSelect,
    onMarkRead,
    onDelete,
    onOpen,
}: {
    notification: Notification;
    isSelected: boolean;
    onSelect: (id: string) => void;
    onMarkRead: (id: string) => void;
    onDelete: (notification: Notification) => void;
    onOpen: (notification: Notification) => void;
}) {
    const config = TYPE_CONFIG[notification.type] ?? TYPE_CONFIG.info;
    const Icon = config.icon;
    const unread = !notification.isRead;

    return (
        <li
            className={cn(
                "group relative flex items-start gap-3 rounded-panel border border-transparent px-4 py-3 transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
                isSelected ? "bg-primary-50 shadow-edge" : unread ? "bg-surface shadow-edge hover:shadow-edge-hover" : "bg-surface-2 hover:bg-surface",
            )}
        >
            <span className="pt-2.5">
                <Checkbox
                    checked={isSelected}
                    onChange={() => onSelect(notification.id)}
                    aria-label={`Sélectionner « ${notification.title} »`}
                />
            </span>

            <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control", config.tile)} aria-hidden>
                <Icon className="size-4" absoluteStrokeWidth />
            </span>

            <div className="min-w-0 flex-1">
                {notification.link ? (
                    <button
                        type="button"
                        onClick={() => onOpen(notification)}
                        className={cn("block max-w-full truncate rounded-[6px] text-left text-[14px] hover:underline underline-offset-2", FOCUS_RING, unread ? "font-semibold text-ink" : "font-medium text-ink-2")}
                    >
                        {notification.title}
                    </button>
                ) : (
                    <h3 className={cn("truncate text-[14px]", unread ? "font-semibold text-ink" : "font-medium text-ink-2")}>{notification.title}</h3>
                )}
                <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-3">{notification.message}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
                    <span>
                        {config.label}, <time dateTime={notification.createdAt}>{formatDate(notification.createdAt)}</time>
                    </span>
                    {unread && <span className="rounded-full bg-primary-100 px-2 py-0.5 font-medium text-primary-700">Non lue</span>}
                </p>
            </div>

            {/* Shown on hover and on keyboard focus inside the row. */}
            <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
                {unread && (
                    <button
                        type="button"
                        onClick={() => onMarkRead(notification.id)}
                        aria-label={`Marquer « ${notification.title} » comme lue`}
                        className={cn("rounded-control p-2 text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96]", FOCUS_RING)}
                    >
                        <Check className="size-4" absoluteStrokeWidth aria-hidden />
                    </button>
                )}
                {notification.link && (
                    <button
                        type="button"
                        onClick={() => onOpen(notification)}
                        aria-label={`Ouvrir « ${notification.title} »`}
                        className={cn("rounded-control p-2 text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink active:scale-[0.96]", FOCUS_RING)}
                    >
                        <ChevronRight className="size-4" absoluteStrokeWidth aria-hidden />
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => onDelete(notification)}
                    aria-label={`Supprimer « ${notification.title} »`}
                    className={cn("rounded-control p-2 text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger-ink active:scale-[0.96]", FOCUS_RING)}
                >
                    <Trash2 className="size-4" absoluteStrokeWidth aria-hidden />
                </button>
            </div>
        </li>
    );
}

// ============================================
// PAGE
// ============================================

export default function NotificationsPage() {
    // Filters are read from the URL (useSearchParams), which needs a Suspense boundary.
    return (
        <Suspense fallback={null}>
            <NotificationsView />
        </Suspense>
    );
}

function NotificationsView() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const queryClient = useQueryClient();
    const { error: showError, success: showSuccess, addToast } = useToast();

    const filterParam = searchParams.get("filtre");
    const filter: FilterType = isFilter(filterParam) ? filterParam : "all";
    const q = searchParams.get("q") ?? "";
    const [searchInput, setSearchInput] = useState(q);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    // Deleted on screen, request not sent yet (undo window).
    const [pendingDelete, setPendingDelete] = useState<Set<string>>(new Set());
    const pendingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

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

    // Search is written to the URL after a short pause in typing.
    useEffect(() => {
        if (searchInput.trim() === q) return;
        const t = setTimeout(() => setParams({ q: searchInput.trim() || null }), 300);
        return () => clearTimeout(t);
    }, [searchInput, q, setParams]);

    const queryKey = useMemo(() => ["sdr-notifications", filter, q] as const, [filter, q]);
    const { data, isLoading, isError, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
        queryKey,
        initialPageParam: null as string | null,
        queryFn: async ({ pageParam }) => {
            const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
            if (filter !== "all") params.set("filter", filter);
            if (q) params.set("q", q);
            if (pageParam) params.set("cursor", pageParam);
            const res = await fetch(`/api/notifications?${params}`);
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? `notifications ${res.status}`);
            return json.data as NotificationsPage;
        },
        getNextPageParam: (last) => last.nextCursor,
    });

    // Selection belongs to one filter: changing it starts afresh.
    useEffect(() => setSelectedIds(new Set()), [filter, q]);

    // A deletion still in its undo window is sent when the page is left.
    useEffect(() => {
        const timers = pendingTimers.current;
        return () => {
            const ids = [...timers.keys()];
            timers.forEach((t) => clearTimeout(t));
            timers.clear();
            if (ids.length > 0) {
                void fetch("/api/notifications", {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ ids }),
                    keepalive: true,
                });
            }
        };
    }, []);

    const first = data?.pages[0];
    const notifications = useMemo(
        () => (data?.pages.flatMap((p) => p.notifications) ?? []).filter((n) => !pendingDelete.has(n.id)),
        [data, pendingDelete],
    );
    const unreadCount = first?.unreadCount ?? 0;
    const matching = Math.max(0, (first?.matching ?? 0) - pendingDelete.size);

    // ── Cache helpers: change rows and counts at once, restore on failure ──
    type Snapshot = InfiniteData<NotificationsPage, string | null> | undefined;
    const snapshot = (): Snapshot => queryClient.getQueryData<InfiniteData<NotificationsPage, string | null>>(queryKey);
    const restore = (s: Snapshot) => queryClient.setQueryData(queryKey, s);
    const markRowsRead = (ids: Set<string> | null) =>
        queryClient.setQueryData<InfiniteData<NotificationsPage, string | null>>(queryKey, (old) => {
            if (!old) return old;
            const newlyRead = old.pages
                .flatMap((p) => p.notifications)
                .filter((n) => !n.isRead && (ids === null || ids.has(n.id))).length;
            return {
                ...old,
                pages: old.pages.map((p, i) => ({
                    ...p,
                    unreadCount: i === 0 ? (ids === null ? 0 : Math.max(0, p.unreadCount - newlyRead)) : p.unreadCount,
                    notifications: p.notifications.map((n) => (ids === null || ids.has(n.id) ? { ...n, isRead: true } : n)),
                })),
            };
        });
    const resync = () => {
        announceChange();
        void queryClient.invalidateQueries({ queryKey: ["sdr-notifications"] });
    };

    // ── Actions ──
    const markRead = async (ids: string[] | null) => {
        const before = snapshot();
        markRowsRead(ids ? new Set(ids) : null);
        const res = await fetch(ids && ids.length === 1 ? `/api/notifications/${ids[0]}` : "/api/notifications", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: ids && ids.length > 1 ? JSON.stringify({ ids }) : undefined,
        }).catch(() => null);
        if (!res?.ok) {
            restore(before);
            showError("Notifications non marquées comme lues", "Vérifiez votre connexion, puis réessayez.");
            return false;
        }
        resync();
        return true;
    };

    const markSelectedAsRead = async () => {
        if (await markRead([...selectedIds])) setSelectedIds(new Set());
    };

    const sendDelete = async (ids: string[]) => {
        ids.forEach((id) => pendingTimers.current.delete(id));
        const res = await fetch("/api/notifications", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids }),
        }).catch(() => null);
        if (res?.ok) {
            // Out of the cached pages first, so the rows do not flash back before the refetch.
            const gone = new Set(ids);
            queryClient.setQueriesData<InfiniteData<NotificationsPage, string | null>>({ queryKey: ["sdr-notifications"] }, (old) =>
                old ? { ...old, pages: old.pages.map((p) => ({ ...p, notifications: p.notifications.filter((n) => !gone.has(n.id)) })) } : old,
            );
        }
        setPendingDelete((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
        });
        if (!res?.ok) {
            showError(
                ids.length > 1 ? "Notifications non supprimées" : "Notification non supprimée",
                "Elles sont de retour dans la liste. Réessayez dans un instant.",
            );
            void refetch();
            return;
        }
        resync();
    };

    // Removed from the list at once; the request leaves after the undo window.
    const deleteWithUndo = (ids: string[]) => {
        if (ids.length === 0) return;
        setPendingDelete((prev) => new Set([...prev, ...ids]));
        setSelectedIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
        });
        const timer = setTimeout(() => void sendDelete(ids), UNDO_MS);
        ids.forEach((id) => pendingTimers.current.set(id, timer));
        addToast({
            type: "success",
            title: ids.length > 1 ? `${ids.length} notifications supprimées` : "Notification supprimée",
            duration: UNDO_MS,
            action: {
                label: "Annuler",
                onClick: () => {
                    clearTimeout(timer);
                    ids.forEach((id) => pendingTimers.current.delete(id));
                    setPendingDelete((prev) => {
                        const next = new Set(prev);
                        ids.forEach((id) => next.delete(id));
                        return next;
                    });
                    showSuccess(ids.length > 1 ? "Notifications restaurées" : "Notification restaurée");
                },
            },
        });
    };

    const openNotification = (n: Notification) => {
        if (!n.isRead) void markRead([n.id]);
        if (n.link) router.push(n.link);
    };

    const toggleSelect = (id: string) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allSelected = notifications.length > 0 && notifications.every((n) => selectedIds.has(n.id));
    const someSelected = selectedIds.size > 0 && !allSelected;
    const selectAll = () => setSelectedIds(allSelected ? new Set() : new Set(notifications.map((n) => n.id)));
    const filtered = filter !== "all" || !!q;

    const liveMessage = isLoading
        ? "Chargement des notifications"
        : isError
          ? ""
          : filtered
            ? `${plural(matching, "notification trouvée", "notifications trouvées")}`
            : `${plural(matching, "notification", "notifications")}`;

    return (
        <div className="mx-auto w-full max-w-[1080px] space-y-4 pb-10">
            {/* Header: title, the three server figures on one line, the actions */}
            <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.02em] text-ink">Notifications</h1>
                    {first && (
                        <p className="mt-0.5 text-[13px] text-ink-3 tabular-nums">
                            <span className={cn(unreadCount > 0 && "font-semibold text-ink")}>{plural(unreadCount, "non lue", "non lues")}</span>
                            {", "}
                            {first.todayCount} aujourd&apos;hui
                            {", "}
                            {first.total} au total
                        </p>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void refetch()}
                        disabled={isFetching}
                        aria-label="Actualiser les notifications"
                        className="active:scale-[0.96]"
                    >
                        <RefreshCw className={cn("size-4", isFetching && "animate-spin motion-reduce:animate-none")} absoluteStrokeWidth aria-hidden />
                    </Button>
                    {unreadCount > 0 && (
                        <Button variant="secondary" size="sm" onClick={() => void markRead(null)} className="active:scale-[0.96]">
                            <CheckCheck className="size-4" absoluteStrokeWidth aria-hidden />
                            Tout marquer comme lu
                        </Button>
                    )}
                </div>
            </header>

            <section className="rounded-card border border-transparent bg-surface shadow-edge" aria-label="Liste des notifications">
                {/* Toolbar: wraps on narrow screens */}
                <div className="flex flex-wrap items-center gap-3 border-b border-line-subtle px-4 py-3">
                    <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                        <label htmlFor="notif-search" className="sr-only">
                            Rechercher dans les notifications
                        </label>
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" absoluteStrokeWidth aria-hidden />
                        <input
                            id="notif-search"
                            type="search"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Rechercher"
                            className={cn("h-9 w-full rounded-control border border-transparent bg-surface-2 pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-4 transition-colors hover:bg-surface-3", FOCUS_RING)}
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrer les notifications">
                        {FILTER_OPTIONS.map((opt) => {
                            const on = filter === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => setParams({ filtre: opt.value === "all" ? null : opt.value })}
                                    className={cn(
                                        "h-8 rounded-full px-3 text-[13px] font-medium transition-colors active:scale-[0.96]",
                                        FOCUS_RING,
                                        on ? "bg-ink text-surface" : "text-ink-2 hover:bg-surface-3",
                                    )}
                                >
                                    {opt.label}
                                    {opt.value === "unread" && unreadCount > 0 && <span className="ml-1 tabular-nums">{unreadCount}</span>}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Selection bar */}
                {notifications.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                        <Checkbox
                            checked={allSelected}
                            indeterminate={someSelected}
                            onChange={selectAll}
                            label={allSelected ? "Tout désélectionner" : "Tout sélectionner"}
                        />
                        {selectedIds.size > 0 && (
                            <div className="ml-auto flex flex-wrap items-center gap-2">
                                <span className="text-[13px] text-ink-3 tabular-nums">
                                    {plural(selectedIds.size, "sélectionnée", "sélectionnées")}
                                </span>
                                <Button variant="ghost" size="sm" onClick={() => void markSelectedAsRead()} className="active:scale-[0.96]">
                                    <Check className="size-4" absoluteStrokeWidth aria-hidden />
                                    Marquer comme lues
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => deleteWithUndo([...selectedIds])}
                                    className="text-danger-ink hover:bg-danger-soft hover:text-danger-ink active:scale-[0.96]"
                                >
                                    <Trash2 className="size-4" absoluteStrokeWidth aria-hidden />
                                    Supprimer
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())} aria-label="Annuler la sélection" className="active:scale-[0.96]">
                                    <X className="size-4" absoluteStrokeWidth aria-hidden />
                                </Button>
                            </div>
                        )}
                    </div>
                )}

                <p role="status" className="sr-only">
                    {liveMessage}
                </p>

                <div className="px-3 pb-3">
                    {isLoading ? (
                        <ul className="space-y-2 pt-3" aria-hidden>
                            {Array.from({ length: 5 }, (_, i) => (
                                <li key={i} className="h-[76px] animate-pulse rounded-panel bg-surface-2 motion-reduce:animate-none" />
                            ))}
                        </ul>
                    ) : isError ? (
                        <LoadError what="vos notifications" variant="inline" onRetry={() => void refetch()} retrying={isFetching} />
                    ) : notifications.length === 0 ? (
                        <EmptyState
                            variant="inline"
                            icon={Bell}
                            title={filtered ? "Aucune notification pour ce filtre" : "Aucune notification"}
                            description={
                                filtered
                                    ? "Choisissez « Toutes » ou videz la recherche pour revoir toute la liste."
                                    : "Vos alertes arriveront ici. Retournez à vos appels en attendant."
                            }
                            action={
                                filtered ? (
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setSearchInput("");
                                            setParams({ filtre: null, q: null });
                                        }}
                                    >
                                        Voir toutes les notifications
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            <ul className="space-y-2">
                                {notifications.map((notification) => (
                                    <NotificationRow
                                        key={notification.id}
                                        notification={notification}
                                        isSelected={selectedIds.has(notification.id)}
                                        onSelect={toggleSelect}
                                        onMarkRead={(id) => void markRead([id])}
                                        onDelete={(n) => deleteWithUndo([n.id])}
                                        onOpen={openNotification}
                                    />
                                ))}
                            </ul>
                            {hasNextPage && (
                                <div className="flex flex-col items-center gap-1 pt-3">
                                    <Button variant="secondary" size="sm" onClick={() => void fetchNextPage()} isLoading={isFetchingNextPage} className="active:scale-[0.96]">
                                        Charger plus
                                    </Button>
                                    <span className="text-[12px] text-ink-3 tabular-nums">
                                        {notifications.length} sur {matching}
                                    </span>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </section>
        </div>
    );
}
