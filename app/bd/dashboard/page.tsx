"use client";

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { Card, Badge, Button, Spinner } from "@/components/ui";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
    Phone,
    Calendar,
    Clock,
    Target,
    ChevronRight,
    TrendingUp,
    TrendingDown,
    Minus,
    Lightbulb,
    Users,
    Mail,
    Linkedin,
    Play,
    Loader2,
    Activity,
    User,
    Building2,
} from "@/components/icons";
import { cn } from "@/lib/utils";

// ============================================
// TYPES
// ============================================

const UnifiedActionDrawer = dynamic(
    () => import("@/components/drawers/UnifiedActionDrawer").then((m) => ({ default: m.UnifiedActionDrawer })),
    { ssr: false },
);

interface SDRStats {
    actionsToday: number;
    meetingsBooked: number;
    callbacksPending: number;
    opportunitiesGenerated: number;
    /** null when last week had no call at the same moment: nothing to compare. */
    weeklyProgress: number | null;
}

interface BDStats {
    totalClients: number;
    activeClients: number;
    pendingOnboarding: number;
    totalMissions: number;
}

interface Mission {
    id: string;
    name: string;
    channel: "CALL" | "EMAIL" | "LINKEDIN";
    client: { name: string };
    progress: number;
    contactsRemaining: number;
    _count: {
        lists: number;
        campaigns: number;
    };
}

interface BDActionItem {
    id: string;
    contactId: string | null;
    companyId: string | null;
    missionId?: string;
    missionName?: string;
    result: string;
    resultLabel: string;
    channel: string;
    campaignName?: string;
    contactName?: string;
    companyName?: string;
    note?: string;
    createdAt: string;
}

// ============================================
// CHANNEL ICONS
// ============================================

const CHANNEL_ICONS = {
    CALL: Phone,
    EMAIL: Mail,
    LINKEDIN: Linkedin,
};

const CHANNEL_COLORS = {
    CALL: "text-amber-500 bg-amber-50",
    EMAIL: "text-blue-500 bg-blue-50",
    LINKEDIN: "text-sky-500 bg-sky-50",
};

// ============================================
// BD DASHBOARD PAGE — Same structure as SDR, BD-specific content
// ============================================

export default function BDDashboardPage() {
    const { data: session } = useSession();
    const [sdrStats, setSdrStats] = useState<SDRStats | null>(null);
    const [bdStats, setBdStats] = useState<BDStats | null>(null);
    const [missions, setMissions] = useState<Mission[]>([]);
    const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [actionsPeriod, setActionsPeriod] = useState<"today" | "all">("today");
    const [myActions, setMyActions] = useState<BDActionItem[]>([]);
    const [actionsLoading, setActionsLoading] = useState(false);
    // Same drawer as the SDR: UnifiedActionDrawer, opened on an action row's contact/company.
    const [drawerTarget, setDrawerTarget] = useState<{ contactId: string | null; companyId: string; missionId?: string; missionName?: string } | null>(null);

    // ============================================
    // FETCH DATA
    // ============================================

    useEffect(() => {
        const fetchData = async () => {
            setIsLoading(true);
            try {
                const [sdrStatsRes, bdStatsRes, missionsRes] = await Promise.all([
                    fetch("/api/sdr/stats"),
                    fetch("/api/bd/stats"),
                    fetch("/api/sdr/missions"),
                ]);

                const [sdrJson, bdJson, missionsJson] = await Promise.all([
                    sdrStatsRes.json(),
                    bdStatsRes.json(),
                    missionsRes.json(),
                ]);

                if (sdrJson.success) setSdrStats(sdrJson.data);
                if (bdJson.success) setBdStats(bdJson.data);
                if (missionsJson.success) {
                    setMissions(missionsJson.data);
                    const saved = typeof window !== "undefined" ? localStorage.getItem("sdr_selected_mission") : null;
                    if (saved && missionsJson.data.some((m: Mission) => m.id === saved)) {
                        setSelectedMissionId(saved);
                    } else if (missionsJson.data.length > 0) {
                        setSelectedMissionId(missionsJson.data[0].id);
                    }
                }
            } catch (err) {
                console.error("Failed to fetch data:", err);
            } finally {
                setIsLoading(false);
            }
        };

        fetchData();
    }, []);

    useEffect(() => {
        const handleMissionChange = (e: CustomEvent) => {
            setSelectedMissionId(e.detail);
        };
        window.addEventListener("sdr_mission_changed", handleMissionChange as EventListener);
        return () => {
            window.removeEventListener("sdr_mission_changed", handleMissionChange as EventListener);
        };
    }, []);

    useEffect(() => {
        const fetchMyActions = async () => {
            setActionsLoading(true);
            try {
                const res = await fetch(`/api/sdr/actions?period=${actionsPeriod}&limit=50`);
                const json = await res.json();
                if (json.success) setMyActions(json.data);
            } catch (err) {
                console.error("Failed to fetch actions:", err);
            } finally {
                setActionsLoading(false);
            }
        };
        fetchMyActions();
    }, [actionsPeriod]);

    const openFicheForAction = async (item: BDActionItem) => {
        if (!item.contactId && !item.companyId) return;
        const ctx = { missionId: item.missionId, missionName: item.missionName };
        if (item.companyId) {
            setDrawerTarget({ contactId: item.contactId, companyId: item.companyId, ...ctx });
            return;
        }
        // Contact-only action: resolve its company, the drawer needs both.
        try {
            const res = await fetch(`/api/contacts/${item.contactId}`);
            const json = await res.json();
            const companyId = json?.data?.company?.id ?? json?.data?.companyId;
            if (json?.success && companyId) setDrawerTarget({ contactId: item.contactId, companyId, ...ctx });
        } catch {
            /* fiche unavailable */
        }
    };

    const activeMission = missions.find((m) => m.id === selectedMissionId);
    const ChannelIcon = activeMission ? CHANNEL_ICONS[activeMission.channel] : Phone;

    const getGreeting = () => {
        const hour = new Date().getHours();
        if (hour < 12) return "Bonjour";
        if (hour < 18) return "Bon après-midi";
        return "Bonsoir";
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="text-center">
                    <Spinner className="size-8 text-primary mx-auto mb-4" />
                    <p className="text-slate-500">Chargement du dashboard...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-fade-in">
            {/* Welcome Header — aligned with the rest of the app */}
            <div className="flex flex-wrap items-end justify-between gap-3 py-2">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">
                        {getGreeting()}, {session?.user?.name?.split(" ")[0] ?? "vous"}
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Votre prospection du jour et l&apos;état de votre portfolio
                    </p>
                </div>
                <Link href="/bd/clients" className="text-sm font-medium text-primary hover:text-primary-hover">
                    Voir mon portfolio
                </Link>
            </div>

            {/* Stats Grid — BD mix: prospection + portfolio */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card className="!p-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center">
                            <Phone className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-slate-900">{sdrStats?.actionsToday || 0}</p>
                            <p className="text-xs text-slate-500">Appels aujourd&apos;hui</p>
                        </div>
                    </div>
                </Card>

                <Card className="!p-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-accent-50 flex items-center justify-center">
                            <Calendar className="w-5 h-5 text-accent" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-accent">{sdrStats?.meetingsBooked || 0}</p>
                            <p className="text-xs text-slate-500">RDV cette semaine</p>
                        </div>
                    </div>
                </Card>

                <Card className="!p-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary-100 flex items-center justify-center">
                            <Building2 className="w-5 h-5 text-primary-700" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-primary-700">{bdStats?.activeClients ?? bdStats?.totalClients ?? 0}</p>
                            <p className="text-xs text-slate-500">Clients actifs</p>
                            <p className="text-[11px] text-slate-400">{bdStats?.totalClients ?? 0} au portfolio</p>
                        </div>
                    </div>
                </Card>

                <Card className="!p-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center">
                            <Clock className="w-5 h-5 text-amber-500" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-amber-600">{bdStats?.pendingOnboarding || 0}</p>
                            <p className="text-xs text-slate-500">Onboardings en cours</p>
                            <p className="text-[11px] text-slate-400">{bdStats?.totalMissions ?? 0} missions suivies</p>
                        </div>
                    </div>
                </Card>
            </div>

            {/* No missions assigned */}
            {missions.length === 0 && (
                <Card className="!p-6 border-dashed border-2 bg-slate-50/50 text-center">
                    <Target className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                    <h3 className="font-semibold text-slate-700">Aucune mission assignée</h3>
                    <p className="text-sm text-slate-500 mt-1">
                        Vous pouvez gérer vos clients et missions depuis le menu.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3 mt-4">
                        <Link href="/bd/clients">
                            <Button variant="outline" size="sm" className="gap-2">
                                <Building2 className="w-4 h-4" />
                                Voir mon portfolio
                            </Button>
                        </Link>
                        <Link href="/bd/missions">
                            <Button variant="outline" size="sm" className="gap-2">
                                <Target className="w-4 h-4" />
                                Missions
                            </Button>
                        </Link>
                    </div>
                </Card>
            )}

            {/* Active Mission Card — tokenized */}
            {activeMission && (
                <Card className="!p-0 overflow-hidden">
                    <div className="bg-inverse p-4 text-white">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Target className="w-5 h-5" />
                                <span className="font-medium">Mission Active</span>
                            </div>
                            <Badge variant="outline" className="!bg-white/20 !text-white !border-white/30">
                                <ChannelIcon className="w-3 h-3 mr-1" />
                                {activeMission.channel === "CALL" ? "Appel" : activeMission.channel === "EMAIL" ? "Email" : "LinkedIn"}
                            </Badge>
                        </div>
                    </div>

                    <div className="p-4 space-y-4 bg-white">
                        <div>
                            <h3 className="font-semibold text-lg text-slate-900">{activeMission.name}</h3>
                            <p className="text-sm text-slate-500">{activeMission.client.name}</p>
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between text-sm">
                                <span className="text-slate-500">Progression</span>
                                <span className="font-medium text-primary">{activeMission.progress || 0}%</span>
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-primary rounded-full transition-all duration-500"
                                    style={{ width: `${activeMission.progress || 0}%` }}
                                />
                            </div>
                        </div>

                        <div className="flex items-center gap-6 text-sm">
                            <div className="flex items-center gap-2">
                                <Users className="w-4 h-4 text-slate-400" />
                                <span className="text-slate-600">{activeMission.contactsRemaining || 0} contacts restants</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Target className="w-4 h-4 text-slate-400" />
                                <span className="text-slate-600">{activeMission._count?.campaigns || 0} campagnes</span>
                            </div>
                        </div>

                        <Link href="/sdr/action" className="block">
                            <Button variant="primary" size="lg" className="w-full gap-2">
                                <Play className="w-5 h-5" />
                                Commencer à prospecter
                            </Button>
                        </Link>
                    </div>
                </Card>
            )}

            {/* Other Missions */}
            {missions.length > 1 && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="font-semibold text-slate-900">Autres Missions</h2>
                        <span className="text-xs text-slate-500">{missions.length} missions assignées</span>
                    </div>

                    <div className="space-y-2">
                        {missions
                            .filter((m) => m.id !== selectedMissionId)
                            .slice(0, 3)
                            .map((mission) => {
                                const Icon = CHANNEL_ICONS[mission.channel];
                                return (
                                    <button
                                        key={mission.id}
                                        type="button"
                                        className="w-full text-left rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                                        onClick={() => {
                                            setSelectedMissionId(mission.id);
                                            if (typeof window !== "undefined") {
                                                localStorage.setItem("sdr_selected_mission", mission.id);
                                                window.dispatchEvent(new CustomEvent("sdr_mission_changed", { detail: mission.id }));
                                            }
                                        }}
                                    >
                                    <Card
                                        className="!p-3 hover:border-primary-300 cursor-pointer transition-all"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div
                                                className={cn(
                                                    "w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0",
                                                    CHANNEL_COLORS[mission.channel]
                                                )}
                                            >
                                                <Icon className="w-5 h-5" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <h3 className="font-medium text-slate-900 truncate">{mission.name}</h3>
                                                <p className="text-xs text-slate-500 truncate">{mission.client.name}</p>
                                            </div>
                                            <ChevronRight className="w-5 h-5 text-slate-400" />
                                        </div>
                                    </Card>
                                    </button>
                                );
                            })}
                    </div>
                </div>
            )}

            {/* My actions — same as SDR */}
            <Card className="!p-4">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                        <Activity className="w-5 h-5 text-primary" />
                        Mes appels et actions
                    </h2>
                    <div className="flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                        <button
                            type="button"
                            onClick={() => setActionsPeriod("today")}
                            className={cn(
                                "px-3 py-1.5 text-sm font-medium rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                                actionsPeriod === "today"
                                    ? "bg-white text-primary font-semibold shadow-sm"
                                    : "text-slate-600 hover:text-slate-900"
                            )}
                        >
                            Aujourd&apos;hui
                        </button>
                        <button
                            type="button"
                            onClick={() => setActionsPeriod("all")}
                            className={cn(
                                "px-3 py-1.5 text-sm font-medium rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                                actionsPeriod === "all"
                                    ? "bg-white text-emerald-600 shadow-sm"
                                    : "text-slate-600 hover:text-slate-900"
                            )}
                        >
                            Tout
                        </button>
                    </div>
                </div>
                {actionsLoading ? (
                    <div className="flex items-center justify-center py-8">
                        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
                    </div>
                ) : myActions.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                        {actionsPeriod === "today" ? "Aucune action aujourd'hui." : "Aucune action enregistrée."}
                    </p>
                ) : (
                    <ul className="space-y-1 max-h-[280px] overflow-y-auto">
                        {myActions.map((item) => {
                            const name = item.contactName || item.companyName || "—";
                            const hasFiche = !!(item.contactId || item.companyId);
                            return (
                                <li key={item.id}>
                                    <button
                                        type="button"
                                        onClick={() => hasFiche && openFicheForAction(item)}
                                        className={cn(
                                            "w-full flex items-center gap-3 p-3 rounded-lg text-left transition-colors",
                                            hasFiche ? "hover:bg-emerald-50 cursor-pointer" : "cursor-default"
                                        )}
                                    >
                                        <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                                            {item.contactId ? (
                                                <User className="w-4 h-4 text-slate-500" />
                                            ) : (
                                                <Building2 className="w-4 h-4 text-slate-500" />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="font-medium text-slate-900 truncate">{name}</p>
                                            <p className="text-xs text-slate-500">
                                                {item.resultLabel}
                                                {item.campaignName ? ` · ${item.campaignName}` : ""}
                                            </p>
                                        </div>
                                        <span className="text-xs text-slate-400 flex-shrink-0">
                                            {new Date(item.createdAt).toLocaleTimeString("fr-FR", {
                                                hour: "2-digit",
                                                minute: "2-digit",
                                            })}
                                        </span>
                                        {hasFiche && <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>

            {/* Quick Tips — BD-specific */}
            <Card className="!p-4 bg-emerald-50 border-emerald-100">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center flex-shrink-0">
                        <Lightbulb className="w-5 h-5 text-emerald-600" />
                    </div>
                    <div>
                        <h3 className="font-medium text-emerald-900">Astuce du jour</h3>
                        <p className="text-sm text-emerald-700 mt-1">
                            Complétez vos onboardings avec un maximum de détails pour faciliter le travail des SDRs.
                            Utilisez les raccourcis clavier (1-6) sur la page Appeler pour gagner du temps.
                        </p>
                        <Link href="/bd/clients" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-600 hover:text-emerald-700 mt-2">
                            Voir mon portfolio <ChevronRight className="w-4 h-4" />
                        </Link>
                    </div>
                </div>
            </Card>

            {/* Weekly Progress */}
            {sdrStats && sdrStats.weeklyProgress === null && (
                <Card className="!p-4">
                    <h3 className="font-medium text-slate-900">Évolution vs semaine dernière</h3>
                    <p className="text-xs text-slate-500 mt-2">
                        Pas encore de données : aucun appel la semaine dernière à la même heure.
                    </p>
                </Card>
            )}
            {sdrStats && sdrStats.weeklyProgress !== null && (
                <Card className="!p-4">
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <h3 className="font-medium text-slate-900">Évolution vs semaine dernière</h3>
                        <span
                            className={cn(
                                "inline-flex items-center gap-1 text-sm font-semibold tabular-nums",
                                sdrStats.weeklyProgress > 0
                                    ? "text-emerald-600"
                                    : sdrStats.weeklyProgress < 0
                                      ? "text-rose-600"
                                      : "text-slate-500",
                            )}
                        >
                            {sdrStats.weeklyProgress > 0 ? (
                                <TrendingUp className="w-4 h-4" />
                            ) : sdrStats.weeklyProgress < 0 ? (
                                <TrendingDown className="w-4 h-4" />
                            ) : (
                                <Minus className="w-4 h-4" />
                            )}
                            {sdrStats.weeklyProgress > 0 ? "+" : ""}{sdrStats.weeklyProgress} %
                        </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className={cn(
                                "h-full rounded-full transition-all duration-500",
                                sdrStats.weeklyProgress < 0 ? "bg-rose-400" : "bg-emerald-500",
                            )}
                            style={{ width: `${Math.min(Math.abs(sdrStats.weeklyProgress), 100)}%` }}
                        />
                    </div>
                    <p className="text-xs text-slate-500 mt-2">
                        {sdrStats.weeklyProgress > 0
                            ? "Plus d'appels cette semaine que la semaine précédente."
                            : sdrStats.weeklyProgress === 0
                              ? "Même volume d'appels que la semaine dernière."
                              : "Moins d'appels que la semaine précédente."}
                    </p>
                </Card>
            )}

            {drawerTarget && (
                <UnifiedActionDrawer
                    isOpen
                    onClose={() => setDrawerTarget(null)}
                    contactId={drawerTarget.contactId}
                    companyId={drawerTarget.companyId}
                    missionId={drawerTarget.missionId ?? selectedMissionId ?? undefined}
                    missionName={drawerTarget.missionName ?? activeMission?.name}
                    enableGooglePhoneLookup
                    onContactSelect={(newContactId) =>
                        setDrawerTarget((prev) => (prev ? { ...prev, contactId: newContactId } : prev))
                    }
                />
            )}
        </div>
    );
}
