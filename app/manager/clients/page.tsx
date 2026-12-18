"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast, Chip } from "@/components/ui";
import {
    Search,
    Plus,
    Building2,
    Target,
    Users,
    RefreshCw,
    Loader2,
    Phone,
    ArrowRight,
    X,
    FileText,
    ChevronDown,
    Pause,
    PlayCircle,
    Ban,
} from "@/components/icons";
import dynamic from "next/dynamic";
import Link from "next/link";
import { AgencyInviteButton } from "@/components/onboarding/AgencyInviteButton";
import { useOpenedOnce } from "@/lib/use-opened-once";
import { CLIENTS_QUERY_KEY } from "@/lib/query-keys";
import { useFeatureEnabled } from "@/lib/runtime-config/license";

// Downloaded when first opened: they are larger than the page itself.
const ClientDrawer = dynamic(() => import("@/components/drawers/ClientDrawer").then((m) => ({ default: m.ClientDrawer })), { ssr: false });
const ClientOnboardingModal = dynamic(() => import("@/components/manager/ClientOnboardingModal").then((m) => ({ default: m.ClientOnboardingModal })), { ssr: false });

// ============================================
// TYPES
// ============================================

interface OnboardingReadiness {
    calendarConnected: boolean;
    personaSet: boolean;
    missionCreated: boolean;
}

interface ClientMission {
    id: string;
    name: string;
    endDate: string;
    isActive: boolean;
    status: string;
}

type ClientStatus = "ACTIVE" | "PAUSED" | "STOPPED";

interface Client {
    id: string;
    name: string;
    industry?: string;
    email?: string;
    phone?: string;
    status: ClientStatus;
    createdAt: string;
    missions: ClientMission[];
    _count: {
        missions: number;
        users: number;
    };
    readiness?: OnboardingReadiness;
    insights?: {
        production?: {
            firstCallAt: string | null;
            plannedMonthDays: number | null;
            plannedWeekDays: number | null;
            workedCallDays: number;
            executedDays: number;
            totalWorkedCallDays: number;
            totalCalls: number;
            totalMeetings: number;
        } | null;
    };
}

const STATUS_CONFIG: Record<
    ClientStatus,
    { label: string; badge: string; dot: string; surface: string; rule: string; muted: boolean; icon: typeof PlayCircle }
> = {
    ACTIVE: {
        label: "Actif",
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dot: "bg-emerald-500",
        surface: "bg-white",
        rule: "bg-emerald-400",
        muted: false,
        icon: PlayCircle,
    },
    PAUSED: {
        label: "En pause",
        badge: "bg-amber-50 text-amber-700 border-amber-200",
        dot: "bg-amber-500",
        surface: "bg-amber-50/30",
        rule: "bg-amber-400",
        muted: false,
        icon: Pause,
    },
    STOPPED: {
        label: "Arrêté",
        badge: "bg-slate-100 text-slate-600 border-slate-200",
        dot: "bg-slate-400",
        surface: "bg-slate-50",
        rule: "bg-slate-300",
        muted: true,
        icon: Ban,
    },
};

const MISSION_FOCUS_ORDER: Record<string, number> = { ACTIVE: 0, PAUSED: 1, DRAFT: 2 };

/** The mission a card talks about: the live one ending first, else paused, else a draft, else the latest. */
function getActiveMission(missions: ClientMission[] | undefined): ClientMission | null {
    if (!missions || missions.length === 0) return null;
    return (
        [...missions].sort(
            (a, b) =>
                (MISSION_FOCUS_ORDER[a.status] ?? 3) - (MISSION_FOCUS_ORDER[b.status] ?? 3) ||
                new Date(a.endDate).getTime() - new Date(b.endDate).getTime(),
        )[0] ?? null
    );
}

type MissionPhase = "draft" | "paused" | "ended" | "live";

/** Where a mission stands. A draft or a paused mission is not « terminée ». */
function missionPhase(mission: ClientMission): MissionPhase {
    if (mission.status === "DRAFT") return "draft";
    if (mission.status === "PAUSED") return "paused";
    if (mission.status === "ACTIVE") return daysUntil(mission.endDate) < 0 ? "ended" : "live";
    return "ended";
}

function daysUntil(dateStr: string): number {
    return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
}

type AttentionKey = "ended" | "ending" | "idle" | "draft" | "noMission" | "noPortal";

const ATTENTION_LABEL: Record<AttentionKey, string> = {
    ended: "Mission terminée",
    ending: "Fin de mission ≤ 30 j",
    idle: "Aucun jour travaillé ce mois",
    draft: "Mission à lancer",
    noMission: "Sans mission",
    noPortal: "Sans accès portail",
};

/** What needs the manager on a client; only live (active) clients are flagged. */
function attentionOf(client: Client): AttentionKey[] {
    if ((client.status || "ACTIVE") !== "ACTIVE") return [];
    const keys: AttentionKey[] = [];
    const mission = getActiveMission(client.missions);
    if (!mission) {
        keys.push("noMission");
    } else {
        const phase = missionPhase(mission);
        if (phase === "ended") keys.push("ended");
        else if (phase === "draft") keys.push("draft");
        else if (phase === "live") {
            const days = daysUntil(mission.endDate);
            if (days <= 30) keys.push("ending");
            const production = client.insights?.production;
            // Not before the 5th: a month always starts with no worked day.
            if (new Date().getDate() >= 5 && (production?.plannedMonthDays ?? 0) > 0 && (production?.workedCallDays ?? 0) === 0) {
                keys.push("idle");
            }
        }
    }
    if (client._count.users === 0) keys.push("noPortal");
    return keys;
}

/** Lower comes first: ended and soon-ending missions, then the rest, paused and stopped last. */
function urgencyOf(client: Client): number {
    const status = client.status || "ACTIVE";
    if (status === "STOPPED") return 1000;
    if (status === "PAUSED") return 500;
    const keys = attentionOf(client);
    if (keys.includes("ended")) return 0;
    if (keys.includes("ending")) {
        const mission = getActiveMission(client.missions);
        return 10 + (mission ? Math.max(0, daysUntil(mission.endDate)) : 0);
    }
    if (keys.includes("idle")) return 50;
    if (keys.includes("draft") || keys.includes("noMission")) return 60;
    if (keys.includes("noPortal")) return 80;
    return 100;
}

// ============================================
// FETCHERS
// ============================================

async function fetchClientsApi(): Promise<Client[]> {
    const res = await fetch("/api/clients");
    const json = await res.json();
    if (!json.success) throw new Error(json.error || "Impossible de charger les clients");
    return json.data;
}

// ============================================
// CLIENTS PAGE
// ============================================

function ClientsPageInner() {
    const queryClient = useQueryClient();
    const staffing = useFeatureEnabled("staffing");
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { error: showError } = useToast();
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<ClientStatus | "ALL">("ALL");
    const [attentionFilter, setAttentionFilter] = useState<AttentionKey | null>(null);

    // Onboarding modal
    const [showOnboardingModal, setShowOnboardingModal] = useState(false);
    const onboardingOpened = useOpenedOnce(showOnboardingModal);

    // Drawer state — mirrored in the URL so a mission is linkable and the
    // back button closes what it opened.
    const [selectedClient, setSelectedClient] = useState<Client | null>(null);
    const [showDrawer, setShowDrawer] = useState(false);
    const drawerOpened = useOpenedOnce(showDrawer);

    const clientParam = searchParams.get("client");
    const missionParam = searchParams.get("mission");
    const missionTabParam = searchParams.get("tab") ?? "general";
    const clientTabParam = searchParams.get("espace");

    const setDrawerUrl = useCallback(
        (
            next: { client?: string | null; mission?: string | null; tab?: string | null },
            mode: "push" | "replace" = "push",
        ) => {
            const params = new URLSearchParams(searchParams.toString());
            for (const [key, value] of Object.entries(next)) {
                if (value) params.set(key, value);
                else params.delete(key);
            }
            const query = params.toString();
            const url = query ? `${pathname}?${query}` : pathname;
            if (mode === "replace") router.replace(url, { scroll: false });
            else router.push(url, { scroll: false });
        },
        [pathname, router, searchParams],
    );

    // Status quick-action menu
    const [statusMenuClientId, setStatusMenuClientId] = useState<string | null>(null);
    const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

    // React Query: clients list
    const {
        data: clients = [],
        isLoading,
        refetch: refetchClients,
        error: clientsError,
    } = useQuery({
        queryKey: CLIENTS_QUERY_KEY,
        queryFn: fetchClientsApi,
    });

    useEffect(() => {
        if (!clientParam) {
            setShowDrawer(false);
            return;
        }
        const match = clients.find((c) => c.id === clientParam);
        if (!match) return;
        setSelectedClient(match);
        setShowDrawer(true);
    }, [clientParam, clients]);

    // ============================================
    // FILTER CLIENTS
    // ============================================

    const filteredClients = clients
        .filter((client) => {
            const matchesSearch =
                client.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                client.industry?.toLowerCase().includes(searchQuery.toLowerCase());
            const matchesStatus = statusFilter === "ALL" || (client.status || "ACTIVE") === statusFilter;
            const matchesAttention = !attentionFilter || attentionOf(client).includes(attentionFilter);
            return matchesSearch && matchesStatus && matchesAttention;
        })
        .sort((a, b) => urgencyOf(a) - urgencyOf(b) || a.name.localeCompare(b.name, "fr"));

    const statusCounts = clients.reduce(
        (acc, c) => {
            const s = c.status || "ACTIVE";
            acc[s] = (acc[s] || 0) + 1;
            return acc;
        },
        { ACTIVE: 0, PAUSED: 0, STOPPED: 0 } as Record<ClientStatus, number>
    );

    // ============================================
    // STATS
    // ============================================

    const totalClients = clients.length;
    const totalRdv = clients.reduce((acc, c) => acc + (c.insights?.production?.totalMeetings ?? 0), 0);
    const attentionCounts = clients.reduce(
        (acc, c) => {
            for (const key of attentionOf(c)) acc[key] += 1;
            return acc;
        },
        { ended: 0, ending: 0, idle: 0, draft: 0, noMission: 0, noPortal: 0 } as Record<AttentionKey, number>
    );
    const attentionKeys = (Object.keys(ATTENTION_LABEL) as AttentionKey[]).filter((key) => attentionCounts[key] > 0);

    // ============================================
    // HANDLE ONBOARDING SUCCESS
    // ============================================

    const handleOnboardingSuccess = () => {
        queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
    };

    const handleClientClick = (client: Client) => {
        setSelectedClient(client);
        setShowDrawer(true);
        setDrawerUrl({ client: client.id, mission: null, tab: null });
    };

    const handleDrawerClose = useCallback(() => {
        setShowDrawer(false);
        setDrawerUrl({ client: null, mission: null, tab: null });
    }, [setDrawerUrl]);

    const handleStatusChange = async (clientId: string, status: ClientStatus) => {
        setStatusMenuClientId(null);
        setUpdatingStatusId(clientId);
        try {
            const res = await fetch(`/api/clients/${clientId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Mise à jour impossible");
            queryClient.setQueryData<Client[]>(CLIENTS_QUERY_KEY, (prev) =>
                prev ? prev.map((c) => (c.id === clientId ? { ...c, status } : c)) : prev
            );
        } catch (e) {
            showError(e instanceof Error ? e.message : "Mise à jour impossible");
        } finally {
            setUpdatingStatusId(null);
        }
    };

    // The drawer sends back its own (smaller) client shape; merge it in.
    const handleClientUpdate = (updatedClient: Partial<Client> & { id: string }) => {
        queryClient.setQueryData<Client[]>(CLIENTS_QUERY_KEY, (prev) =>
            prev ? prev.map((c) => (c.id === updatedClient.id ? { ...c, ...updatedClient } : c)) : prev
        );
        setSelectedClient((prev) => (prev ? { ...prev, ...updatedClient } : null));
    };

    // The list the manager is going through, in the order they see it.
    const drawerIndex = selectedClient ? filteredClients.findIndex((c) => c.id === selectedClient.id) : -1;
    const drawerNav =
        drawerIndex >= 0
            ? {
                  index: drawerIndex,
                  total: filteredClients.length,
                  onPrev: drawerIndex > 0 ? () => handleClientClick(filteredClients[drawerIndex - 1]) : undefined,
                  onNext: drawerIndex < filteredClients.length - 1 ? () => handleClientClick(filteredClients[drawerIndex + 1]) : undefined,
              }
            : undefined;

    if (clientsError) {
        return (
            <div className="flex flex-col items-center justify-center py-20 gap-4">
                <p className="text-sm text-red-600">{(clientsError as Error).message}</p>
                <button
                    onClick={() => refetchClients()}
                    className="mgr-btn-primary flex items-center gap-2"
                >
                    <RefreshCw className="w-4 h-4" />
                    Réessayer
                </button>
            </div>
        );
    }

    if (isLoading && clients.length === 0) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="flex flex-col items-center gap-3">
                    <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
                    <p className="text-sm text-slate-500">Chargement des clients...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header: one primary action, the rest stays quiet */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Clients</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        {statusCounts.ACTIVE} actif{statusCounts.ACTIVE > 1 ? "s" : ""} · {totalRdv} RDV générés
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <AgencyInviteButton />
                    <Link
                        href="/manager/playbook/import"
                        className="flex items-center gap-2 h-10 px-4 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                        <FileText className="w-4 h-4" />
                        Importer un playbook
                    </Link>
                    <button
                        onClick={() => setShowOnboardingModal(true)}
                        className="mgr-btn-primary flex items-center gap-2 h-10 px-5 text-sm font-medium"
                    >
                        <Plus className="w-4 h-4" />
                        Nouveau client
                    </button>
                </div>
            </div>

            {/* À traiter: every chip filters the list */}
            {attentionKeys.length > 0 && (
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="À traiter">
                    <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-500">À traiter</span>
                    {attentionKeys.map((key) => (
                        <Chip
                            key={key}
                            selected={attentionFilter === key}
                            count={attentionCounts[key]}
                            onClick={() => setAttentionFilter(attentionFilter === key ? null : key)}
                        >
                            {ATTENTION_LABEL[key]}
                        </Chip>
                    ))}
                </div>
            )}

            {/* Status filter tabs */}
            <div className="flex items-center gap-1.5 border-b border-slate-200">
                {([
                    { key: "ALL", label: "Tous", count: totalClients },
                    { key: "ACTIVE", label: STATUS_CONFIG.ACTIVE.label, count: statusCounts.ACTIVE },
                    { key: "PAUSED", label: STATUS_CONFIG.PAUSED.label, count: statusCounts.PAUSED },
                    { key: "STOPPED", label: STATUS_CONFIG.STOPPED.label, count: statusCounts.STOPPED },
                ] as const).map((tab) => {
                    const isActive = statusFilter === tab.key;
                    return (
                        <button
                            key={tab.key}
                            onClick={() => setStatusFilter(tab.key)}
                            className={`relative flex items-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors -mb-px border-b-2 ${
                                isActive
                                    ? "text-primary-600 border-primary-600"
                                    : "text-slate-500 border-transparent hover:text-slate-700"
                            }`}
                        >
                            {tab.label}
                            <span
                                className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                                    isActive ? "bg-primary-50 text-primary-600" : "bg-slate-100 text-slate-500"
                                }`}
                            >
                                {tab.count}
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* Premium Search */}
            <div className="relative max-w-md">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                    type="text"
                    placeholder="Rechercher par nom, secteur..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="mgr-search-input w-full h-11 pl-12 pr-4 text-sm text-slate-900"
                />
                {searchQuery && (
                    <button
                        onClick={() => setSearchQuery("")}
                        className="absolute right-4 top-1/2 -translate-y-1/2 p-1 hover:bg-slate-100 rounded-full transition-colors"
                    >
                        <X className="w-4 h-4 text-slate-400" />
                    </button>
                )}
            </div>

            {/* Clients Grid */}
            {filteredClients.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-2xl border border-slate-200">
                    <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4">
                        <Building2 className="w-8 h-8 text-slate-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">
                        {searchQuery || statusFilter !== "ALL" || attentionFilter ? "Aucun résultat trouvé" : "Aucun client"}
                    </h3>
                    <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
                        {searchQuery
                            ? "Essayez de modifier vos termes de recherche."
                            : attentionFilter
                            ? `Aucun client ne correspond à « ${ATTENTION_LABEL[attentionFilter]} ».`
                            : statusFilter !== "ALL"
                            ? `Aucun client avec le statut "${STATUS_CONFIG[statusFilter].label}".`
                            : "Commencez par ajouter votre premier client."}
                    </p>
                    {!searchQuery && statusFilter === "ALL" && !attentionFilter && (
                        <button
                            onClick={() => setShowOnboardingModal(true)}
                            className="mgr-btn-primary inline-flex items-center gap-2"
                        >
                            <Plus className="w-4 h-4" />
                            Ajouter un client
                        </button>
                    )}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 animate-in fade-in duration-500">
                    {filteredClients.map((client) => {
                        const hasPortal = client._count.users > 0;
                        const production = client.insights?.production;
                        const status = client.status || "ACTIVE";
                        const statusInfo = STATUS_CONFIG[status];
                        const isMenuOpen = statusMenuClientId === client.id;

                        // Mission — the heart of the card
                        const mission = getActiveMission(client.missions);
                        const phase = mission ? missionPhase(mission) : null;
                        const missionEnded = phase === "ended";
                        const missionDays = mission ? daysUntil(mission.endDate) : null;
                        const worked = production?.workedCallDays ?? 0;
                        const planned = production?.plannedMonthDays ?? null;
                        const progressPct = planned && planned > 0 ? Math.min(100, Math.round((worked / planned) * 100)) : 0;

                        return (
                            <div
                                key={client.id}
                                onClick={() => handleClientClick(client)}
                                className={`group relative flex flex-col rounded-xl border border-slate-200 ${statusInfo.surface} ${statusInfo.muted ? "opacity-75 hover:opacity-100" : ""} hover:border-primary-300 hover:shadow-sm transition-colors cursor-pointer overflow-hidden`}
                            >
                                {/* status rule */}
                                <div className={`absolute inset-y-0 left-0 w-0.5 ${statusInfo.rule}`} />

                                <div className="flex flex-col gap-3.5 p-4">
                                    {/* Header */}
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0 text-sm font-semibold text-slate-500">
                                                {client.name.charAt(0).toUpperCase()}
                                            </div>
                                            <div className="min-w-0">
                                                <h3 className="text-[15px] font-semibold text-slate-900 group-hover:text-primary-600 transition-colors truncate">
                                                    {client.name}
                                                </h3>
                                                <p className="text-xs text-slate-500 truncate">
                                                    {client.industry || "Secteur non spécifié"}
                                                </p>
                                            </div>
                                        </div>

                                        {/* Status pill — clickable */}
                                        <div className="relative flex-shrink-0">
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setStatusMenuClientId(isMenuOpen ? null : client.id);
                                                }}
                                                disabled={updatingStatusId === client.id}
                                                className={`flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${statusInfo.badge} hover:brightness-95 disabled:opacity-50`}
                                            >
                                                <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot}`} />
                                                {statusInfo.label}
                                                {updatingStatusId === client.id ? (
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                ) : (
                                                    <ChevronDown className="w-3 h-3 opacity-60" />
                                                )}
                                            </button>

                                            {isMenuOpen && (
                                                <>
                                                    <div
                                                        className="fixed inset-0 z-40"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setStatusMenuClientId(null);
                                                        }}
                                                    />
                                                    <div
                                                        className="absolute right-0 top-full mt-1 w-36 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        {(Object.keys(STATUS_CONFIG) as ClientStatus[]).map((key) => {
                                                            const opt = STATUS_CONFIG[key];
                                                            const OptIcon = opt.icon;
                                                            return (
                                                                <button
                                                                    key={key}
                                                                    onClick={() => handleStatusChange(client.id, key)}
                                                                    className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium hover:bg-slate-50 transition-colors ${key === status ? "text-slate-900 bg-slate-50" : "text-slate-600"}`}
                                                                >
                                                                    <OptIcon className="w-3.5 h-3.5 text-slate-400" />
                                                                    {opt.label}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {/* Mission — hero */}
                                    <div className="space-y-1.5">
                                        {/* Days worked against days planned: staffing only. */}
                                        {staffing && (
                                            <>
                                                <div className="flex items-baseline justify-between">
                                                    <span className="text-xs text-slate-500">Jours travaillés · ce mois</span>
                                                    <span className="text-sm font-semibold text-slate-900 tabular-nums">
                                                        {worked}
                                                        <span className="font-normal text-slate-400"> / {planned ?? "—"}</span>
                                                    </span>
                                                </div>
                                                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                                    <div className="h-full rounded-full bg-primary-500" style={{ width: `${progressPct}%` }} />
                                                </div>
                                            </>
                                        )}
                                        {/* Mission end — color only when it matters */}
                                        {mission ? (
                                            <p
                                                className={`text-xs font-medium ${
                                                    missionEnded
                                                        ? "text-red-500"
                                                        : phase === "live" && missionDays !== null && missionDays <= 30
                                                        ? "text-amber-600"
                                                        : "text-slate-500"
                                                }`}
                                            >
                                                {phase === "draft"
                                                    ? "Mission en brouillon, pas encore lancée"
                                                    : phase === "paused"
                                                    ? "Mission en pause"
                                                    : missionEnded
                                                    ? `Mission terminée le ${new Date(mission.endDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}`
                                                    : missionDays !== null && missionDays <= 30
                                                    ? `Mission · fin dans ${missionDays}j`
                                                    : `Mission · fin le ${new Date(mission.endDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}`}
                                            </p>
                                        ) : (
                                            <p className="text-xs text-slate-400">Aucune mission</p>
                                        )}
                                    </div>

                                    {/* Secondary stats — quiet inline */}
                                    <div className="flex items-center gap-4 text-xs text-slate-600">
                                        <span className="flex items-center gap-1.5">
                                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="font-semibold tabular-nums text-slate-900">{production?.totalCalls ?? 0}</span>
                                            <span className="text-slate-400">appels</span>
                                        </span>
                                        <span className="flex items-center gap-1.5">
                                            <Target className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="font-semibold tabular-nums text-slate-900">{production?.totalMeetings ?? 0}</span>
                                            <span className="text-slate-400">RDV</span>
                                        </span>
                                        <span className="flex items-center gap-1.5">
                                            <Users className="w-3.5 h-3.5 text-slate-400" />
                                            <span className="font-semibold tabular-nums text-slate-900">{client._count.users}</span>
                                        </span>
                                    </div>
                                </div>

                                {/* Footer */}
                                <div className="mt-auto flex items-center justify-between px-4 py-2.5 border-t border-slate-100">
                                    <div className="flex items-center gap-1.5">
                                        {hasPortal && (
                                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">Portail</span>
                                        )}
                                    </div>
                                    <span className="flex items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-primary-600 transition-colors">
                                        Gérer <ArrowRight className="w-3.5 h-3.5" />
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Client Drawer */}
            {drawerOpened && <ClientDrawer
                isOpen={showDrawer}
                onClose={handleDrawerClose}
                client={selectedClient}
                onUpdate={handleClientUpdate}
                openMissionId={missionParam}
                onOpenMission={(missionId) =>
                    setDrawerUrl({
                        client: selectedClient?.id ?? clientParam,
                        mission: missionId,
                        tab: missionId ? "general" : null,
                    })
                }
                missionTab={missionTabParam}
                initialTab={clientTabParam}
                nav={drawerNav}
                onMissionTabChange={(tab) =>
                    setDrawerUrl(
                        { client: selectedClient?.id ?? clientParam, mission: missionParam, tab },
                        "replace",
                    )
                }
                onDelete={() => {
                    setSelectedClient(null);
                    handleDrawerClose();
                    queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
                }}
            />}

            {/* Client Onboarding Modal */}
            {onboardingOpened && <ClientOnboardingModal
                isOpen={showOnboardingModal}
                onClose={() => {
                    setShowOnboardingModal(false);
                }}
                onSuccess={handleOnboardingSuccess}
                onOpenClient={(clientId) => {
                    setShowOnboardingModal(false);
                    setDrawerUrl({ client: clientId, mission: null, tab: null });
                }}
            />}
        </div>
    );
}

export default function ClientsPage() {
    return (
        <Suspense fallback={null}>
            <ClientsPageInner />
        </Suspense>
    );
}
