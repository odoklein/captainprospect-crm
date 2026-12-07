"use client";

import { useEffect, useRef, useState, ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
    Drawer,
    Button,
    Badge,
    Tabs,
    useToast,
    ConfirmModal,
    Modal,
    DatePicker,
    DrawerHeader,
    SegmentedControl,
} from "@/components/ui";
import { CLIENTS_QUERY_KEY, clientDetailQueryKey } from "@/lib/query-keys";
import {
    DayBlock,
    useActionStatusConfig,
    type NormalizedCall,
} from "@/components/activity/CallActivity";
import {
    InlineText,
    InlineSelect,
    InlineToggle,
    PopoverPanel,
} from "./_inline/InlineField";
import { ClientCalCredentials } from "./_sections/ClientCalCredentials";
import dynamic from "next/dynamic";
import { MissionWorkspace } from "@/components/missions/MissionWorkspace";
import { ClientAnalyticsPanel } from "./_sections/ClientAnalyticsPanel";
import { ReachInboxWorkspace } from "@/components/emailing/ReachInboxWorkspace";
import { OnboardingChecklist, onboardingChecklistKey } from "@/components/onboarding/OnboardingChecklist";
import { AccessLinksCard } from "@/components/onboarding/AccessLinksCard";
import { ClientOnboardingLinkCard } from "@/components/onboarding/ClientOnboardingLinkCard";
import { WeeklyBilanModal } from "@/components/reporting/WeeklyBilanModal";
import { WeeklyBilanFromUrl } from "@/components/reporting/WeeklyBilanFromUrl";
import type { ChecklistView } from "@/lib/onboarding/checklist-service";
import { NewMissionDialog } from "@/components/missions/NewMissionDialog";
import { DailyReportBody, type DailyReportLike } from "@/components/sdr/DailyReportView";
import {
    MISSION_STATUS_CONFIG,
    type MissionStatusValue,
} from "@/lib/constants/missionStatus";
import {
    Building2,
    Mail,
    Phone,
    Briefcase,
    Copy,
    Target,
    Users,
    Link as LinkIcon,
    ExternalLink,
    Trash2,
    ShieldCheck,
    ShieldAlert,
    KeyRound,
    Activity,
    Plus,
    FileText,
    Settings2,
    UserCog,
    TrendingUp,
    PlayCircle,
    PauseCircle,
    FileCheck2,
    Archive,
    MoreHorizontal,
    CircleDashed,
    Crosshair,
    ChevronRight,
    Inbox,
    User as UserIcon,
    CheckCircle2,
    MessageSquare,
    PhoneCall,
    CalendarDays,
    ChevronDown,
    Pause,
    Ban,
    RefreshCw,
    Receipt,
    ChevronLeft,
    Loader2,
} from "@/components/icons";
import { cn } from "@/lib/utils";

// Full session management (create, edit, tasks, e-mail summary, projects).
// Loaded when the Suivi tab is opened on it: it is large.
const ClientSessionsPanel = dynamic(
    () =>
        import("@/components/manager/ClientSessionsWorkspace").then((m) => ({
            default: function ClientSessionsPanel({ clientId }: { clientId: string }) {
                return <m.ClientSessionsWorkspace clientId={clientId} />;
            },
        })),
    {
        ssr: false,
        loading: () => (
            <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-primary-500" aria-label="Chargement des sessions" />
            </div>
        ),
    },
);

// ============================================================================
// TYPES
// ============================================================================

type ClientStatus = "ACTIVE" | "PAUSED" | "STOPPED";

interface Client {
    id: string;
    name: string;
    industry?: string;
    email?: string;
    phone?: string;
    status?: ClientStatus;
    createdAt: string;
    bookingUrl?: string;
    _count: {
        missions: number;
        users: number;
    };
    portalShowCallHistory?: boolean;
    portalShowDatabase?: boolean;
    rdvEmailNotificationsEnabled?: boolean;
}

interface MissionLite {
    id: string;
    name: string;
    objective?: string | null;
    status: MissionStatusValue;
    createdAt?: string;
    startDate?: string | null;
    endDate?: string | null;
    channel?: string | null;
    _count?: { campaigns?: number; lists?: number; sdrAssignments?: number };
    campaigns?: Array<{ id: string; name: string; icp?: string | null }>;
    lists?: Array<{ id: string; name: string; type?: string; _count?: { companies?: number } }>;
    missionPlans?: MissionPlanLite[];
}

interface MissionPlanLite {
    id: string;
    frequency: number;
    preferredDays: string[];
    timePreference?: string | null;
    customStartTime?: string | null;
    customEndTime?: string | null;
    startDate?: string;
    endDate?: string | null;
}

interface ClientUserLite {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
    lastSignInAt: string | null;
    lastConnectedAt: string | null;
    createdAt: string;
}

interface InterlocuteurLite {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    jobTitle: string | null;
    createdAt: string;
    portalUser?: { id: string; email: string; name: string | null; isActive: boolean } | null;
}

interface ClientProductionInsights {
    month: string;
    firstCallAt?: string | null;
    plannedMonthDays: number | null;
    plannedWeekDays: number | null;
    plannedMonthDaysFromWeekly?: number | null;
    hasMonthlyPlan?: boolean;
    executedDays: number;
    workedCallDays?: number;
    totalWorkedCallDays?: number;
    totalActions: number;
    totalCalls: number;
    totalMeetings: number;
}

type EngagementStatut = "BROUILLON" | "ACTIF" | "EXPIRE" | "RENOUVELE" | "RESILIE" | "ARCHIVE";

interface ClientEngagementInsights {
    id: string;
    offreTarifId: string;
    dureeMois: number;
    debut: string;
    fin: string;
    statut: EngagementStatut;
    renouvellement?: string | null;
    penaliteResiliation?: string | null;
    fixeOverride?: number | string | null;
    rdvOverride?: number | string | null;
    offreTarif: { id: string; nom: string; fixeMensuel: number | string; prixParRdv: number | string };
}

interface ClientActionInsight {
    id: string;
    createdAt: string;
    callbackDate?: string | null;
    result: string;
    channel: string;
    note?: string | null;
    duration?: number | null;
    sdr: { id: string; name: string | null };
    company?: { id: string; name: string } | null;
    contact?: {
        id: string;
        firstName?: string | null;
        lastName?: string | null;
        title?: string | null;
        company?: { id: string; name: string } | null;
    } | null;
    campaign: {
        id: string;
        name: string;
        mission: { id: string; name: string };
    };
}

interface ClientSdrFeedbackInsight extends DailyReportLike {
    id: string;
    submittedAt: string;
    sdr: { id: string; name: string | null; email: string };
    mission?: { id: string; name: string } | null;
    missions: Array<{ mission: { id: string; name: string } }>;
}

interface ClientDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    client: Client | null;
    onUpdate?: (client: Client) => void;
    onDelete?: () => void;
    /**
     * Drill-down state. The parent owns it so it can live in the URL and old
     * /manager/missions/[id] links can land straight on a mission.
     */
    openMissionId?: string | null;
    onOpenMission?: (missionId: string | null) => void;
    missionTab?: string;
    onMissionTabChange?: (tab: string) => void;
    /** Tab to open on, e.g. from `?espace=sessions` links (RDV feedback). */
    initialTab?: string | null;
    /** Previous / next client of the list the manager is going through. */
    nav?: { index: number; total: number; onPrev?: () => void; onNext?: () => void };
}

// Four tabs. The old names keep working in links (`?espace=sessions` from the RDV
// feedback, e-mails, bookmarks): they land on the tab and view that replaced them.
type TabId = "missions" | "suivi" | "acces" | "fiche";
type SuiviView = "sessions" | "activite" | "avis" | "performance";
const TAB_IDS: readonly TabId[] = ["missions", "suivi", "acces", "fiche"];
const SUIVI_VIEWS: readonly SuiviView[] = ["sessions", "activite", "avis", "performance"];

function resolveTab(value: string | null | undefined): { tab: TabId; view: SuiviView } {
    const legacy: Record<string, { tab: TabId; view: SuiviView }> = {
        apercu: { tab: "fiche", view: "sessions" },
        onboarding: { tab: "fiche", view: "sessions" },
        sessions: { tab: "suivi", view: "sessions" },
        activite: { tab: "suivi", view: "activite" },
        "avis-sdr": { tab: "suivi", view: "avis" },
        analytics: { tab: "suivi", view: "performance" },
    };
    if (!value) return { tab: "missions", view: "sessions" };
    if (legacy[value]) return legacy[value];
    if ((TAB_IDS as readonly string[]).includes(value)) return { tab: value as TabId, view: "sessions" };
    const [tab, view] = value.split(".");
    if (tab === "suivi" && (SUIVI_VIEWS as readonly string[]).includes(view)) return { tab: "suivi", view: view as SuiviView };
    return { tab: "missions", view: "sessions" };
}

const DRAWER_EXPANDED_KEY = "cp:clientDrawerExpanded";

interface ClientSessionTask {
    id: string;
    label: string;
    assignee?: string | null;
    assigneeRole?: "SDR" | "MANAGER" | "DEV" | "ALWAYS" | null;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT" | null;
    doneAt?: string | null;
}

interface ClientSessionLite {
    id: string;
    type: string;
    date: string;
    recordingUrl?: string | null;
    crMarkdown?: string | null;
    summaryEmail?: string | null;
    tasks?: ClientSessionTask[];
}

// ============================================================================
// HELPERS
// ============================================================================

async function fetchClientDetail(clientId: string) {
    const res = await fetch(`/api/clients/${clientId}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || "Impossible de charger le client");
    return json.data;
}

async function fetchMailboxes() {
    const res = await fetch("/api/email/mailboxes?includeShared=true");
    const json = await res.json();
    if (json.success && Array.isArray(json.data)) return json.data as Array<{
        id: string;
        email: string;
        displayName: string | null;
    }>;
    return [];
}

function formatDate(d?: string | null) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("fr-FR", {
        year: "numeric",
        month: "short",
        day: "numeric",
    });
}

function formatRelative(d?: string | null) {
    if (!d) return "Jamais";
    const diff = Date.now() - new Date(d).getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return "À l’instant";
    if (min < 60) return `Il y a ${min} min`;
    const hours = Math.floor(min / 60);
    if (hours < 24) return `Il y a ${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `Il y a ${days}j`;
    return formatDate(d);
}

const ROLE_TONE: Record<string, { label: string; variant: "primary" | "success" | "warning" | "danger" | "default" }> = {
    MANAGER: { label: "Manager", variant: "primary" },
    SDR: { label: "SDR", variant: "success" },
    BOOKER: { label: "Booker", variant: "warning" },
    CLIENT: { label: "Client", variant: "default" },
    COMMERCIAL: { label: "Commercial", variant: "default" },
    DEVELOPER: { label: "Dev", variant: "default" },
    BUSINESS_DEVELOPER: { label: "BizDev", variant: "default" },
};

const ACTION_LABELS: Record<string, string> = {
    MEETING_BOOKED: "RDV pris",
    CALLBACK_REQUESTED: "Rappel demandé",
    RAPPEL: "Rappel",
    RELANCE: "Relance",
    INTERESTED: "Intéressé",
    NO_RESPONSE: "Pas de réponse",
    NOT_INTERESTED: "Pas intéressé",
    DISQUALIFIED: "Disqualifié",
    ENVOIE_MAIL: "Email envoyé",
};

function formatMonth(month?: string) {
    if (!month) return "Mois en cours";
    const [year, monthNumber] = month.split("-").map(Number);
    return new Date(year, monthNumber - 1, 1).toLocaleDateString("fr-FR", {
        month: "long",
        year: "numeric",
    });
}

function toNumber(v: number | string | null | undefined): number | null {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
}

function formatEuro(v: number | string | null | undefined): string {
    const n = toNumber(v);
    return n === null ? "—" : `${n.toLocaleString("fr-FR")} €`;
}

const CLIENT_STATUS_CONFIG: Record<
    ClientStatus,
    { label: string; badge: string; dot: string; icon: typeof PlayCircle }
> = {
    ACTIVE: { label: "Actif", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", icon: PlayCircle },
    PAUSED: { label: "En pause", badge: "bg-amber-50 text-amber-700 border-amber-200", dot: "bg-amber-500", icon: Pause },
    STOPPED: { label: "Arrêté", badge: "bg-slate-100 text-slate-600 border-slate-200", dot: "bg-slate-400", icon: Ban },
};

const ENGAGEMENT_STATUT_OPTIONS: Array<{
    value: EngagementStatut;
    label: string;
    tone: "default" | "success" | "warning" | "danger" | "info";
}> = [
    { value: "BROUILLON", label: "Brouillon", tone: "default" },
    { value: "ACTIF", label: "Actif", tone: "success" },
    { value: "RENOUVELE", label: "Renouvelé", tone: "info" },
    { value: "EXPIRE", label: "Expiré", tone: "warning" },
    { value: "RESILIE", label: "Résilié", tone: "danger" },
    { value: "ARCHIVE", label: "Archivé", tone: "default" },
];

// ============================================================================
// SECTION CARD — reference image style (title + Edit Info + 2-col grid)
// ============================================================================

function SectionCard({
    title,
    icon,
    action,
    children,
    muted,
}: {
    title: string;
    icon?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
    muted?: boolean;
}) {
    return (
        <div
            className={
                "rounded-2xl border border-slate-200/80 " +
                (muted ? "bg-slate-50/50" : "bg-white")
            }
        >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                    {icon && (
                        <div className="w-7 h-7 rounded-lg bg-primary-50 text-primary-600 flex items-center justify-center">
                            {icon}
                        </div>
                    )}
                    <h3 className="text-sm font-bold text-slate-900 tracking-tight">{title}</h3>
                </div>
                {action}
            </div>
            <div className="p-5">{children}</div>
        </div>
    );
}

// ============================================================================
// STAT PILL (header stats row)
// ============================================================================

function StatPill({
    icon,
    value,
    label,
    tone = "indigo",
}: {
    icon: ReactNode;
    value: ReactNode;
    label: string;
    tone?: "indigo" | "emerald" | "amber" | "slate";
}) {
    const tones: Record<string, string> = {
        indigo: "bg-primary-50 text-primary-600 border-primary-100",
        emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
        amber: "bg-amber-50 text-amber-600 border-amber-100",
        slate: "bg-slate-50 text-slate-600 border-slate-100",
    };
    return (
        <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-slate-200">
            <div className={`w-9 h-9 rounded-lg border flex items-center justify-center ${tones[tone]}`}>
                {icon}
            </div>
            <div>
                <div className="text-base font-bold text-slate-900 leading-none">{value}</div>
                <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mt-1">
                    {label}
                </div>
            </div>
        </div>
    );
}

// ============================================================================
// VITAL (client header strip: a figure and its label, no box)
// ============================================================================

function Vital({
    label,
    children,
    hint,
    tone,
}: {
    label: string;
    children: ReactNode;
    hint?: ReactNode;
    tone?: "warn" | "bad";
}) {
    return (
        <div className="min-w-[104px]">
            <p className="text-[11px] font-medium text-slate-500">{label}</p>
            <p
                className={cn(
                    "mt-0.5 text-lg font-semibold leading-tight tabular-nums",
                    tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-600" : "text-slate-900",
                )}
            >
                {children}
            </p>
            {hint && <div className="mt-1 text-[11px] text-slate-400">{hint}</div>}
        </div>
    );
}

/** Whole days from now to a date; negative once it is past. */
function daysUntil(date: string): number {
    return Math.ceil((new Date(date).getTime() - Date.now()) / 86_400_000);
}

const MISSION_ORDER: Record<MissionStatusValue, number> = { ACTIVE: 0, PAUSED: 1, DRAFT: 2, COMPLETED: 3, ARCHIVED: 4 };

// ============================================================================
// MAIN
// ============================================================================

export function ClientDrawer({
    isOpen,
    onClose,
    client,
    onUpdate,
    onDelete,
    openMissionId,
    onOpenMission,
    missionTab,
    onMissionTabChange,
    initialTab,
    nav,
}: ClientDrawerProps) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();

    const start = resolveTab(initialTab);
    const startTab: TabId = start.tab;
    const [activeTab, setActiveTab] = useState<TabId>(startTab);
    const [suiviView, setSuiviView] = useState<SuiviView>(start.view);
    const [showClosedMissions, setShowClosedMissions] = useState(false);
    const [showOnboarding, setShowOnboarding] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [scriptModalMission, setScriptModalMission] = useState<MissionLite | null>(null);
    const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
    const [statusMenuOpen, setStatusMenuOpen] = useState(false);
    const [savingStatus, setSavingStatus] = useState(false);
    const moreBtnRef = useRef<HTMLButtonElement | null>(null);
    const [moreOpen, setMoreOpen] = useState(false);
    const [showNewMission, setShowNewMission] = useState(false);

    // Width preference: 1180px by default, near-full for script/BDD work.
    const [isExpanded, setIsExpanded] = useState(false);
    useEffect(() => {
        if (typeof window === "undefined") return;
        setIsExpanded(window.localStorage.getItem(DRAWER_EXPANDED_KEY) === "1");
    }, []);
    const toggleExpanded = () => {
        setIsExpanded((prev) => {
            const next = !prev;
            if (typeof window !== "undefined") {
                window.localStorage.setItem(DRAWER_EXPANDED_KEY, next ? "1" : "0");
            }
            return next;
        });
    };

    /**
     * Drill-down state lives here, and the URL mirrors it.
     *
     * It used to be the other way round: a click called the parent, which pushed
     * a new URL, and the drawer only opened once useSearchParams re-rendered.
     * One broken link in that chain and the click did nothing at all. Owning the
     * state locally makes the click immediate; the URL still follows so deep
     * links and the back button keep working, and an external change (a deep
     * link, the back button) syncs back in through the effect below.
     */
    const [activeMissionId, setActiveMissionId] = useState<string | null>(openMissionId ?? null);
    const [activeMissionTab, setActiveMissionTab] = useState(missionTab ?? "general");

    useEffect(() => {
        if (openMissionId === undefined) return;
        setActiveMissionId(openMissionId);
    }, [openMissionId]);

    useEffect(() => {
        if (missionTab === undefined) return;
        setActiveMissionTab(missionTab);
    }, [missionTab]);

    // A different client means a different mission list: never keep the old one.
    // Guarded by a ref so this does not fire on mount and wipe out a deep link
    // (?client=X&mission=Y), which is the one path that has to survive here.
    const lastClientIdRef = useRef<string | undefined>(client?.id);
    useEffect(() => {
        if (lastClientIdRef.current === client?.id) return;
        lastClientIdRef.current = client?.id;
        setActiveMissionId(openMissionId ?? null);
    }, [client?.id, openMissionId]);

    const openMission = (id: string | null, tab: string = "general") => {
        setActiveMissionId(id);
        setActiveMissionTab(tab);
        onOpenMission?.(id);
        onMissionTabChange?.(tab);
    };

    const changeMissionTab = (tab: string) => {
        setActiveMissionTab(tab);
        onMissionTabChange?.(tab);
    };

    // React Query: full client detail
    const { data: clientDetail, isLoading: detailLoading } = useQuery({
        queryKey: clientDetailQueryKey(client?.id ?? null),
        queryFn: () => fetchClientDetail(client!.id),
        enabled: isOpen && !!client?.id,
    });

    // Onboarding checklist progress (tab badge; same cache as the tab itself)
    const { data: onboardingChecklist } = useQuery<ChecklistView | null>({
        queryKey: onboardingChecklistKey(client?.id ?? ""),
        queryFn: async () => {
            const res = await fetch(`/api/clients/${client!.id}/onboarding-checklist`);
            const json = await res.json();
            if (!json.success) throw new Error(json.error);
            return json.data;
        },
        enabled: isOpen && !!client?.id,
        staleTime: 30_000,
    });

    // Mailboxes list (loaded once while drawer is open)
    const { data: mailboxes = [] } = useQuery({
        queryKey: ["manager", "mailboxes"],
        queryFn: fetchMailboxes,
        enabled: isOpen,
        staleTime: 60_000,
    });

    // Sessions & CRs (compact read-only view)
    const [bilanOpen, setBilanOpen] = useState(false);
    const { data: sessions = [] } = useQuery<ClientSessionLite[]>({
        queryKey: ["client-sessions", client?.id],
        queryFn: async () => {
            const res = await fetch(`/api/clients/${client!.id}/sessions`);
            const json = await res.json();
            return json.success ? (json.data ?? []) : [];
        },
        enabled: isOpen && !!client?.id,
    });

    // Reset tab when switching clients
    useEffect(() => {
        if (client) {
            setActiveTab(startTab);
            setSuiviView(start.view);
            setShowClosedMissions(false);
        }
    }, [client?.id]);

    // `[` and `]` go to the previous / next client while no field has the focus.
    useEffect(() => {
        if (!isOpen || !nav) return;
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key === "[") nav.onPrev?.();
            if (event.key === "]") nav.onNext?.();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, nav]);

    // ─── save helper (single-field PATCH) ────────────────────────────────────
    const saveField = async (patch: Record<string, unknown>) => {
        if (!client) return;
        const res = await fetch(`/api/clients/${client.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
        });
        const json = await res.json();
        if (!json.success) {
            showError("Erreur", json.error || "Impossible de mettre à jour");
            throw new Error(json.error);
        }
        success("Mis à jour", "Modifications enregistrées");
        queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
        queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
        if (onUpdate) onUpdate({ ...client, ...patch } as Client);
    };

    const copyToClipboard = (text: string, label: string) => {
        navigator.clipboard.writeText(text);
        success("Copié", `${label} copié dans le presse-papier`);
    };

    // Invalidate client detail + list after engagement create/edit/renew
    const refreshClientQueries = () => {
        if (!client) return;
        queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
        queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
    };

    // ─── change client status (Actif / En pause / Arrêté) ─────────────────────
    const changeStatus = async (next: ClientStatus) => {
        if (!client) return;
        setStatusMenuOpen(false);
        setSavingStatus(true);
        try {
            await saveField({ status: next });
        } finally {
            setSavingStatus(false);
        }
    };

    const handleDeleteConfirm = async () => {
        if (!client) return;
        setIsDeleting(true);
        try {
            const res = await fetch(`/api/clients/${client.id}`, { method: "DELETE" });
            const json = await res.json();
            if (json.success) {
                success("Client supprimé", `${client.name} et toutes les données associées ont été supprimés`);
                setShowDeleteConfirm(false);
                queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
                queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
                onClose();
                onDelete?.();
            } else {
                showError("Erreur", json.error || "Impossible de supprimer le client");
            }
        } catch {
            showError("Erreur", "Impossible de supprimer le client");
        } finally {
            setIsDeleting(false);
        }
    };

    // Same palette and ordering the client portal resolves, from the same
    // endpoint — otherwise "the same view" would drift on colour alone.
    // Must stay above the `!client` early return: it is a hook, and running it
    // only when a client is set changes the hook count between renders.
    const { resultMeta, statusOrder } = useActionStatusConfig();

    if (!client) return null;

    const missions: MissionLite[] = (clientDetail?.missions ?? []) as MissionLite[];
    const usersList: ClientUserLite[] = (clientDetail?.users ?? []) as ClientUserLite[];
    const interlocuteurs: InterlocuteurLite[] = (clientDetail?.interlocuteurs ?? []) as InterlocuteurLite[];
    const production = clientDetail?.insights?.production as ClientProductionInsights | undefined;
    const engagement = clientDetail?.insights?.engagement as ClientEngagementInsights | null | undefined;
    const recentActions = (clientDetail?.insights?.recentActions ?? []) as ClientActionInsight[];
    const sdrFeedback = (clientDetail?.insights?.sdrFeedback ?? []) as ClientSdrFeedbackInsight[];
    const onboardingData = (clientDetail?.onboarding?.onboardingData ?? {}) as {
        defaultMailboxId?: string;
        icp?: string;
        portalAllowExport?: boolean;
    };
    const bookingUrl = (client.bookingUrl ?? clientDetail?.bookingUrl ?? "") as string;
    const icp = onboardingData.icp || "";
    const defaultMailboxId = onboardingData.defaultMailboxId || "";

    const clientStatus: ClientStatus = (clientDetail?.status ?? client.status ?? "ACTIVE") as ClientStatus;
    const statusInfo = CLIENT_STATUS_CONFIG[clientStatus];

    const activeMissionsCount = missions.filter((m) => m.status === "ACTIVE").length;
    const activeMissionPlans = missions.flatMap((mission) =>
        (mission.missionPlans ?? []).map((plan) => ({ mission, plan })),
    );
    const onlyActivePlan = activeMissionPlans.length === 1 ? activeMissionPlans[0] : null;

    const savePlanFrequency = async (plan: MissionPlanLite, nextFrequency: number) => {
        const weekdays = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"];
        const currentDays = plan.preferredDays ?? [];
        const preferredDays = [
            ...currentDays,
            ...weekdays.filter((day) => !currentDays.includes(day)),
        ].slice(0, nextFrequency);

        setSavingPlanId(plan.id);
        try {
            const res = await fetch(`/api/mission-plans/${plan.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ frequency: nextFrequency, preferredDays }),
            });
            const json = await res.json();
            if (!json.success) {
                showError("Erreur", json.error || "Impossible de mettre Ã  jour le planning");
                throw new Error(json.error);
            }
            success("Planning mis Ã  jour", `${nextFrequency} jour${nextFrequency > 1 ? "s" : ""} / semaine enregistrÃ©`);
            queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
            queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
        } finally {
            setSavingPlanId(null);
        }
    };

    // What the manager reads first: this month's pace and the next deadline.
    const workedDays = production?.workedCallDays ?? production?.executedDays ?? 0;
    const plannedDays = production?.plannedMonthDays ?? null;
    const paceBarPct = plannedDays && plannedDays > 0 ? Math.min(100, Math.round((workedDays / plannedDays) * 100)) : 0;
    const nextMissionEnd = missions
        .filter((m) => m.status === "ACTIVE" && m.endDate)
        .map((m) => ({ mission: m, days: daysUntil(m.endDate as string) }))
        .sort((a, b) => a.days - b.days)[0] ?? null;
    const onboardingTotal = onboardingChecklist?.progress.total ?? 0;
    const onboardingDoneCount = onboardingChecklist?.progress.done ?? 0;
    const onboardingComplete = onboardingTotal > 0 && onboardingDoneCount >= onboardingTotal;

    const changeMissionStatus = async (mission: MissionLite, next: MissionStatusValue) => {
        const res = await fetch(`/api/missions/${mission.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: next }),
        });
        const json = await res.json();
        if (!json.success) {
            showError("Erreur", json.error || "Changement de statut refusé");
            throw new Error(json.error);
        }
        success("Statut mis à jour", MISSION_STATUS_CONFIG[next].label);
        queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
    };

    // ───────────────────────────────────────────────────────────────────────
    // HEADER (hero)
    // ───────────────────────────────────────────────────────────────────────

    const Header = (
        <DrawerHeader
            className="items-center sm:px-6"
            onClose={onClose}
            title={
                <InlineText
                    value={client.name}
                    onSave={(v) => saveField({ name: v })}
                    valueClassName="text-[15px] font-medium !text-slate-900"
                    className="!mb-0 [&_button]:!mx-0"
                />
            }
            subtitle={
                <>
                    {client.industry || "Secteur non spécifié"} · Client depuis{" "}
                    {new Date(client.createdAt).toLocaleDateString("fr-FR", { month: "short", year: "numeric" })}
                </>
            }
            left={<>
            {/* Monogram */}
            <div className="hidden sm:flex w-10 h-10 flex-shrink-0 rounded-lg bg-slate-100 items-center justify-center text-slate-500 text-base font-semibold">
                {client.name[0]?.toUpperCase() || "?"}
            </div>

            {/* Client status pill */}
            <div className="relative flex-shrink-0">
                <button
                    onClick={() => setStatusMenuOpen((v) => !v)}
                    disabled={savingStatus}
                    className={`flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-lg border text-xs font-medium transition-colors ${statusInfo.badge} hover:brightness-95 disabled:opacity-50`}
                >
                    <span className={`w-1.5 h-1.5 rounded-full ${statusInfo.dot}`} />
                    {statusInfo.label}
                    <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                </button>
                {statusMenuOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={() => setStatusMenuOpen(false)} />
                        <div className="absolute left-0 top-full mt-1 w-36 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden">
                            {(Object.keys(CLIENT_STATUS_CONFIG) as ClientStatus[]).map((key) => {
                                const opt = CLIENT_STATUS_CONFIG[key];
                                const OptIcon = opt.icon;
                                return (
                                    <button
                                        key={key}
                                        onClick={() => changeStatus(key)}
                                        className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium hover:bg-slate-50 transition-colors ${key === clientStatus ? "text-slate-900 bg-slate-50" : "text-slate-600"}`}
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
            </>}
            right={<>
            {nav && nav.total > 1 && (
                <div className="mr-1 flex items-center gap-0.5" role="group" aria-label="Parcourir les clients">
                    <button
                        type="button"
                        onClick={nav.onPrev}
                        disabled={!nav.onPrev}
                        aria-label="Client précédent"
                        title="Client précédent ( [ )"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-30"
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="px-1 text-xs tabular-nums text-slate-500" aria-live="polite">
                        {nav.index + 1} / {nav.total}
                    </span>
                    <button
                        type="button"
                        onClick={nav.onNext}
                        disabled={!nav.onNext}
                        aria-label="Client suivant"
                        title="Client suivant ( ] )"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-30"
                    >
                        <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                </div>
            )}
            {/* Overflow menu */}
            <button
                ref={moreBtnRef}
                onClick={() => setMoreOpen((v) => !v)}
                aria-label="Plus d’actions"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors flex-shrink-0"
            >
                <MoreHorizontal className="w-5 h-5" />
            </button>
            <PopoverPanel open={moreOpen} onClose={() => setMoreOpen(false)} anchor={moreBtnRef} width={200} align="end">
                <div className="py-1">
                    <Link
                        href="/manager/billing/clients"
                        className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                    >
                        <Receipt className="w-4 h-4 text-slate-400" />
                        Coordonnées de facturation
                    </Link>
                    <div className="border-t border-slate-100 my-1" />
                    <button
                        onClick={() => {
                            setMoreOpen(false);
                            setShowDeleteConfirm(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                    >
                        <Trash2 className="w-4 h-4" />
                        Supprimer le client
                    </button>
                </div>
            </PopoverPanel>
            </>}
        />
    );

    // ───────────────────────────────────────────────────────────────────────
    // TAB: APERÇU
    // ───────────────────────────────────────────────────────────────────────

    const OnboardingSection =
        onboardingComplete && !showOnboarding ? (
            <button
                type="button"
                onClick={() => setShowOnboarding(true)}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
            >
                <span className="flex items-center gap-2.5 text-sm font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                    Onboarding terminé ({onboardingDoneCount}/{onboardingTotal})
                </span>
                <span className="flex items-center gap-1 text-xs font-medium text-slate-500">
                    Afficher <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                </span>
            </button>
        ) : (
            <div className="space-y-4">
                <ClientOnboardingLinkCard clientId={client.id} />
                <OnboardingChecklist clientId={client.id} />
                <AccessLinksCard clientId={client.id} />
            </div>
        );

    const OverviewTab = (
        <div className="space-y-5">
            {/* Onboarding stays on top until it is finished, then sinks to the bottom */}
            {!onboardingComplete && OnboardingSection}

            {/* Informations de base */}
            <SectionCard title="Informations de base" icon={<Building2 className="w-3.5 h-3.5" />}>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                    <InlineText
                        label="Nom du client"
                        value={client.name}
                        icon={<Building2 className="w-3.5 h-3.5" />}
                        onSave={(v) => saveField({ name: v })}
                    />
                    <InlineText
                        label="Secteur d’activité"
                        value={client.industry || ""}
                        icon={<Briefcase className="w-3.5 h-3.5" />}
                        onSave={(v) => saveField({ industry: v })}
                    />
                    <InlineText
                        label="Email de contact"
                        value={client.email || ""}
                        type="email"
                        icon={<Mail className="w-3.5 h-3.5" />}
                        onSave={(v) => saveField({ email: v })}
                        trailing={
                            client.email ? (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        copyToClipboard(client.email!, "Email");
                                    }}
                                    className="text-slate-300 hover:text-slate-500"
                                >
                                    <Copy className="w-3 h-3" />
                                </button>
                            ) : null
                        }
                    />
                    <InlineText
                        label="Téléphone"
                        value={client.phone || ""}
                        type="tel"
                        icon={<Phone className="w-3.5 h-3.5" />}
                        onSave={(v) => saveField({ phone: v })}
                    />
                    <div className="col-span-2">
                        <InlineText
                            label="URL de réservation (Calendly, etc.)"
                            value={bookingUrl}
                            type="url"
                            icon={<LinkIcon className="w-3.5 h-3.5" />}
                            onSave={(v) => saveField({ bookingUrl: v })}
                            trailing={
                                bookingUrl ? (
                                    <a
                                        href={bookingUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="text-slate-300 hover:text-primary-600"
                                    >
                                        <ExternalLink className="w-3 h-3" />
                                    </a>
                                ) : null
                            }
                        />
                    </div>
                </div>
            </SectionCard>

            {/* Production — mission-derived, calm */}
            <SectionCard
                title={`Production · ${formatMonth(production?.month)}`}
                icon={<CalendarDays className="w-3.5 h-3.5" />}
            >
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <p className="text-xs text-slate-500">Jours prévus / mois</p>
                        <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                            {production?.plannedMonthDays ?? "—"}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            {production?.hasMonthlyPlan ? "Plan mensuel cumulé" : "Depuis les jours / semaine"}
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <p className="text-xs text-slate-500">Jours prévus / semaine</p>
                        {onlyActivePlan ? (
                            <div className="mt-1 max-w-[160px]">
                                <InlineSelect
                                    value={String(onlyActivePlan.plan.frequency)}
                                    options={[1, 2, 3, 4, 5].map((day) => ({
                                        value: String(day),
                                        label: `${day} jour${day > 1 ? "s" : ""} / semaine`,
                                    }))}
                                    onSave={(value) => savePlanFrequency(onlyActivePlan.plan, Number(value))}
                                />
                            </div>
                        ) : (
                            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                                {production?.plannedWeekDays ?? "—"}
                            </p>
                        )}
                        <p className="mt-1 text-xs text-slate-400">Fréquence des missions actives</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <p className="text-xs text-slate-500">Jours avec appels</p>
                        <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                            {production?.workedCallDays ?? production?.executedDays ?? 0}
                        </p>
                        <p className="mt-1 text-xs text-slate-400 tabular-nums">
                            {production?.totalCalls ?? 0} appels · {production?.totalMeetings ?? 0} RDV
                        </p>
                    </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">Premier appel :</span>
                    <span className="tabular-nums">
                        {production?.firstCallAt ? formatDate(production.firstCallAt) : "Aucun appel enregistré"}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="tabular-nums">
                        {production?.totalWorkedCallDays ?? 0} jour{(production?.totalWorkedCallDays ?? 0) > 1 ? "s" : ""} travaillés depuis le lancement
                    </span>
                </div>
                {activeMissionPlans.length > 1 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                        <p className="text-xs text-slate-500">Planning par mission</p>
                        {activeMissionPlans.map(({ mission, plan }) => (
                            <div key={plan.id} className="flex items-center justify-between gap-3">
                                <p className="text-sm font-medium text-slate-800 truncate">{mission.name}</p>
                                <div className="w-32 flex-shrink-0">
                                    <InlineSelect
                                        value={String(plan.frequency)}
                                        options={[1, 2, 3, 4, 5].map((day) => ({
                                            value: String(day),
                                            label: `${day} j / sem.`,
                                        }))}
                                        onSave={(value) => savePlanFrequency(plan, Number(value))}
                                        readOnly={savingPlanId === plan.id}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </SectionCard>

            {/* Engagement — editable */}
            <EngagementSection
                engagement={engagement ?? null}
                clientId={client.id}
                onChanged={refreshClientQueries}
            />

            {/* ICP / Persona */}
            <SectionCard title="Persona idéal (ICP)" icon={<Crosshair className="w-3.5 h-3.5" />}>
                <InlineText
                    value={icp}
                    placeholder="Décrivez l’ICP de ce client (secteur, taille, poste cible, douleur, budget…)"
                    onSave={(v) => saveField({ icp: v })}
                    multiline
                    valueClassName="!whitespace-pre-wrap !text-slate-700 !font-normal leading-relaxed"
                />
            </SectionCard>

            {onboardingComplete && OnboardingSection}
        </div>
    );

    // ───────────────────────────────────────────────────────────────────────
    // TAB: MISSIONS
    // ───────────────────────────────────────────────────────────────────────

    const orderedMissions = [...missions].sort((a, b) => MISSION_ORDER[a.status] - MISSION_ORDER[b.status]);
    const liveMissions = orderedMissions.filter((m) => m.status !== "COMPLETED" && m.status !== "ARCHIVED");
    const closedMissions = orderedMissions.filter((m) => m.status === "COMPLETED" || m.status === "ARCHIVED");

    const renderMissionRows = (list: MissionLite[]) => (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {list.map((m, idx) => (
                <MissionRow
                    key={m.id}
                    mission={m}
                    isLast={idx === list.length - 1}
                    onOpen={(tab) => openMission(m.id, tab)}
                    onScriptClick={() => setScriptModalMission(m)}
                    onStatusChange={(next) => changeMissionStatus(m, next)}
                />
            ))}
        </div>
    );

    const MissionsTab = (
        <div className="space-y-8">
            <section className="space-y-4" aria-labelledby="client-missions-title">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 id="client-missions-title" className="text-base font-bold text-slate-900">Missions</h3>
                        <p className="mt-0.5 text-sm text-slate-500">
                            {detailLoading
                                ? "Chargement…"
                                : missions.length === 0
                                ? "Aucune mission pour l’instant"
                                : `${activeMissionsCount} active${activeMissionsCount > 1 ? "s" : ""} sur ${missions.length}`}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowNewMission(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 text-sm font-medium text-white transition-colors hover:bg-primary-500"
                    >
                        <Plus className="h-4 w-4" aria-hidden /> Nouvelle mission
                    </button>
                </div>

                {detailLoading ? (
                    <div className="space-y-px overflow-hidden rounded-xl border border-slate-200 bg-white" aria-busy="true" aria-label="Chargement des missions">
                        {[0, 1].map((i) => (
                            <div key={i} className="flex items-center gap-4 px-5 py-4">
                                <div className="h-10 w-10 animate-pulse rounded-xl bg-slate-100" />
                                <div className="flex-1 space-y-2">
                                    <div className="h-3.5 w-48 animate-pulse rounded bg-slate-100" />
                                    <div className="h-3 w-72 animate-pulse rounded bg-slate-100" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : missions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center">
                        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                            <Target className="h-5 w-5 text-slate-400" aria-hidden />
                        </div>
                        <p className="text-sm font-medium text-slate-700">Ce client n’a pas encore de mission</p>
                        <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                            Une mission regroupe les bases à appeler, le script et l’équipe qui travaille pour ce client.
                        </p>
                        <button
                            type="button"
                            onClick={() => setShowNewMission(true)}
                            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                            <Plus className="h-4 w-4" aria-hidden /> Créer la première mission
                        </button>
                    </div>
                ) : (
                    <>
                        {liveMissions.length > 0 ? (
                            renderMissionRows(liveMissions)
                        ) : (
                            <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
                                Aucune mission en cours.
                            </p>
                        )}
                        {closedMissions.length > 0 && (
                            <div className="space-y-3">
                                <button
                                    type="button"
                                    onClick={() => setShowClosedMissions((v) => !v)}
                                    aria-expanded={showClosedMissions}
                                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
                                >
                                    <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", showClosedMissions && "rotate-90")} aria-hidden />
                                    Terminées et archivées ({closedMissions.length})
                                </button>
                                {showClosedMissions && renderMissionRows(closedMissions)}
                            </div>
                        )}
                    </>
                )}
            </section>

            {/* E-mail campaigns linked to this client (ReachInbox) */}
            <ReachInboxWorkspace variant="manager" clientId={client.id} />
        </div>
    );

    // ───────────────────────────────────────────────────────────────────────
    // TAB: ACCÈS (team + portal users)
    // ───────────────────────────────────────────────────────────────────────

    const AccessTab = (
        <div className="space-y-5">
            <SectionCard
                title="Utilisateurs portail client"
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                action={
                    <Link
                        href={`/manager/clients/${client.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 hover:bg-primary-100 text-xs font-semibold uppercase tracking-wider transition-colors"
                    >
                        {usersList.length > 0 ? "Gérer" : "Créer un accès"}
                        <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                }
            >
                {usersList.length === 0 ? (
                    <div className="text-center py-6">
                        <ShieldAlert className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-sm text-slate-600">Ce client n’a pas encore d’accès au portail.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-100 -mx-5">
                        {usersList.map((u) => {
                            const role = ROLE_TONE[u.role] ?? { label: u.role, variant: "default" as const };
                            return (
                                <div
                                    key={u.id}
                                    className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50/60 transition-colors"
                                >
                                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 font-semibold text-sm flex-shrink-0">
                                        {(u.name || u.email)[0]?.toUpperCase()}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="text-sm font-semibold text-slate-900 truncate">
                                                {u.name || u.email}
                                            </p>
                                            <Badge variant={role.variant} className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0">
                                                {role.label}
                                            </Badge>
                                            <Badge variant="primary" className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0">
                                                Accès portail client
                                            </Badge>
                                            {!u.isActive && (
                                                <Badge variant="danger" className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0">
                                                    Désactivé
                                                </Badge>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-500 truncate mt-0.5">{u.email}</p>
                                    </div>
                                    <div className="text-right flex-shrink-0">
                                        <p className="text-xs text-slate-500">Dernière connexion</p>
                                        <p className="text-xs font-medium text-slate-700 mt-0.5">
                                            {formatRelative(u.lastSignInAt || u.lastConnectedAt)}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </SectionCard>

            <SectionCard
                title="Accès agenda client (Cal)"
                icon={<KeyRound className="w-3.5 h-3.5" />}
            >
                <ClientCalCredentials clientId={client.id} />
            </SectionCard>

            <SectionCard title="Matrice de permissions" icon={<UserCog className="w-3.5 h-3.5" />} muted>
                <div className="space-y-1">
                    <InlineToggle
                        label="Voir l’historique d’appels"
                        description="Le client peut consulter tous les appels passés par les SDRs"
                        value={!!client.portalShowCallHistory}
                        onSave={(v) => saveField({ portalShowCallHistory: v })}
                    />
                    <InlineToggle
                        label="Voir la base de données prospects"
                        description="Le client peut consulter les contacts et entreprises ciblés"
                        value={!!client.portalShowDatabase}
                        onSave={(v) => saveField({ portalShowDatabase: v })}
                    />
                    <InlineToggle
                        label="Autoriser l’export de la base"
                        description="Le client peut télécharger ses données en CSV (désactivé par défaut)"
                        value={onboardingData.portalAllowExport === true}
                        onSave={(v) => saveField({ portalAllowExport: v })}
                    />
                    <InlineToggle
                        label="Recevoir les notifications de RDV"
                        description="Envoi d’un email à chaque nouveau rendez-vous"
                        value={client.rdvEmailNotificationsEnabled !== false}
                        onSave={(v) => saveField({ rdvEmailNotificationsEnabled: v })}
                    />
                    <div className="pt-3 mt-2 border-t border-slate-100">
                        <p className="text-xs text-slate-500 mb-1.5">Boîte mail par défaut</p>
                        <InlineSelect
                            value={defaultMailboxId}
                            placeholder="Aucune — le SDR choisit"
                            options={[
                                { value: "", label: "Aucune — le SDR choisit", icon: <CircleDashed className="w-3.5 h-3.5" /> },
                                ...mailboxes.map((mb) => ({
                                    value: mb.id,
                                    label: mb.displayName ? `${mb.displayName} <${mb.email}>` : mb.email,
                                    icon: <Mail className="w-3.5 h-3.5 text-primary-500" />,
                                })),
                            ]}
                            onSave={(v) => saveField({ defaultMailboxId: v })}
                        />
                    </div>
                </div>
            </SectionCard>
        </div>
    );

    // ───────────────────────────────────────────────────────────────────────
    // TAB: INTERLOCUTEURS
    // ───────────────────────────────────────────────────────────────────────

    const InterlocuteursTab = (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="text-base font-bold text-slate-900">Interlocuteurs</h3>
                    <p className="text-sm text-slate-500 mt-0.5">
                        {interlocuteurs.length} contact{interlocuteurs.length > 1 ? "s" : ""} chez ce client
                    </p>
                </div>
                <Link
                    href={`/manager/clients/${client.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50 hover:border-slate-300 transition-all"
                >
                    <Plus className="w-4 h-4" /> Ajouter
                </Link>
            </div>

            {interlocuteurs.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center">
                    <UserIcon className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-700">Aucun interlocuteur</p>
                    <p className="text-xs text-slate-500 mt-1">
                        Ajoutez les contacts du client pour ce compte.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-3">
                    {interlocuteurs.map((i) => (
                        <div
                            key={i.id}
                            className="rounded-xl border border-slate-200 bg-white p-4 hover:border-primary-200 hover:shadow-sm transition-all"
                        >
                            <div className="flex items-start gap-3">
                                <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-semibold text-sm flex-shrink-0">
                                    {i.firstName[0]}
                                    {i.lastName[0]}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-slate-900 truncate">
                                        {i.firstName} {i.lastName}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                        <Badge variant="default" className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0">
                                            Interlocuteur
                                        </Badge>
                                        {i.portalUser && (
                                            <Badge variant="primary" className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0">
                                                Commercial
                                            </Badge>
                                        )}
                                    </div>
                                    {i.jobTitle && (
                                        <p className="text-xs text-slate-500 truncate mt-0.5">{i.jobTitle}</p>
                                    )}
                                    <div className="flex flex-col gap-1 mt-2">
                                        {i.email && (
                                            <a
                                                href={`mailto:${i.email}`}
                                                className="inline-flex items-center gap-1.5 text-xs text-primary-600 hover:underline truncate"
                                            >
                                                <Mail className="w-3 h-3 flex-shrink-0" />
                                                <span className="truncate">{i.email}</span>
                                            </a>
                                        )}
                                        {i.phone && (
                                            <a
                                                href={`tel:${i.phone}`}
                                                className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900"
                                            >
                                                <Phone className="w-3 h-3 flex-shrink-0" />
                                                {i.phone}
                                            </a>
                                        )}
                                    </div>
                                    {i.portalUser && (
                                        <div className="mt-2.5 pt-2.5 border-t border-slate-100">
                                            <Badge
                                                variant={i.portalUser.isActive ? "success" : "default"}
                                                className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0 gap-1"
                                            >
                                                <ShieldCheck className="w-2.5 h-2.5" />
                                                {i.portalUser.isActive ? "Portail actif" : "Portail désactivé"}
                                            </Badge>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );

    // ───────────────────────────────────────────────────────────────────────
    // TAB: ACTIVITÉ (derived timeline)
    // ───────────────────────────────────────────────────────────────────────

    type TimelineEvent = {
        id: string;
        date: string;
        type: "client" | "mission" | "access" | "contact";
        title: string;
        description?: string;
        tone: "indigo" | "emerald" | "amber" | "slate";
    };

    const timeline: TimelineEvent[] = (() => {
        const events: TimelineEvent[] = [];
        events.push({
            id: `client-${client.id}`,
            date: client.createdAt,
            type: "client",
            title: "Client créé",
            description: `${client.name} ajouté à la plateforme`,
            tone: "indigo",
        });
        missions.forEach((m) => {
            if (m.createdAt) {
                events.push({
                    id: `mission-${m.id}`,
                    date: m.createdAt,
                    type: "mission",
                    title: `Mission créée · ${m.name}`,
                    description: MISSION_STATUS_CONFIG[m.status]?.label,
                    tone: m.status === "ACTIVE" ? "emerald" : "slate",
                });
            }
        });
        usersList.forEach((u) => {
            events.push({
                id: `user-${u.id}`,
                date: u.createdAt,
                type: "access",
                title: `Accès accordé · ${u.name || u.email}`,
                description: `Rôle : ${ROLE_TONE[u.role]?.label ?? u.role}`,
                tone: "amber",
            });
        });
        interlocuteurs.forEach((i) => {
            events.push({
                id: `contact-${i.id}`,
                date: i.createdAt,
                type: "contact",
                title: `Interlocuteur ajouté · ${i.firstName} ${i.lastName}`,
                description: i.jobTitle || undefined,
                tone: "slate",
            });
        });
        return events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    })();

    const toneToClass: Record<string, string> = {
        indigo: "bg-primary-500",
        emerald: "bg-emerald-500",
        amber: "bg-amber-500",
        slate: "bg-slate-400",
    };

    const AdministrativeActivityTimeline = (
        <div className="space-y-4">
            <div>
                <h3 className="text-base font-bold text-slate-900">Activité récente</h3>
                <p className="text-sm text-slate-500 mt-0.5">
                    Dérivé des événements disponibles (création, missions, accès, contacts)
                </p>
            </div>

            {timeline.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center">
                    <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-700">Aucune activité</p>
                </div>
            ) : (
                <div className="relative pl-6">
                    <div className="absolute left-[11px] top-2 bottom-2 w-px bg-slate-200" />
                    <div className="space-y-4">
                        {timeline.map((e) => (
                            <div key={e.id} className="relative">
                                <div
                                    className={`absolute -left-6 top-1.5 w-[11px] h-[11px] rounded-full ring-4 ring-white ${toneToClass[e.tone]}`}
                                />
                                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-slate-300 transition-colors">
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="text-sm font-semibold text-slate-900">{e.title}</p>
                                        <p className="text-xs text-slate-400 flex-shrink-0">
                                            {formatRelative(e.date)}
                                        </p>
                                    </div>
                                    {e.description && (
                                        <p className="text-xs text-slate-500 mt-1">{e.description}</p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );

    // ───────────────────────────────────────────────────────────────────────
    // RENDER
    // ───────────────────────────────────────────────────────────────────────

    const actionsByDay = recentActions.reduce<Record<string, ClientActionInsight[]>>((groups, action) => {
        const day = new Date(action.createdAt).toLocaleDateString("fr-CA");
        (groups[day] ||= []).push(action);
        return groups;
    }, {});

    /**
     * The drawer's actions carry the SDR, which the client's own feed does not.
     * Mapping them onto the portal's call shape lets the exact same components
     * render here, with the SDR added through CallCard's extra slot rather than
     * a forked card.
     */
    const sdrByCallId = new Map(recentActions.map((a) => [a.id, a.sdr?.name ?? null]));
    const toNormalizedCalls = (actions: ClientActionInsight[]): NormalizedCall[] =>
        actions.map((a) => ({
            id: a.id,
            createdAt: a.createdAt,
            callbackDate: a.callbackDate ?? null,
            result: a.result,
            note: a.note ?? null,
            duration: a.duration ?? null,
            company: a.company ? { name: a.company.name } : null,
            contact: {
                firstName: a.contact?.firstName ?? null,
                lastName: a.contact?.lastName ?? null,
                title: a.contact?.title ?? null,
                email: null,
                phone: null,
                company: { name: a.contact?.company?.name ?? a.company?.name ?? "\u2014" },
            },
            campaign: { name: a.campaign.name, mission: { name: a.campaign.mission.name } },
        }));

    const ActivityTab = (
        <div className="space-y-4">
            <div>
                <h3 className="text-base font-bold text-slate-900">Activité opérationnelle</h3>
                <p className="text-sm text-slate-500 mt-0.5">
                    Même lecture que le portail client, enrichie avec le SDR concerné.
                </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
                <StatPill icon={<PhoneCall className="w-4 h-4" />} value={production?.totalCalls ?? 0} label="Appels ce mois" tone="indigo" />
                <StatPill icon={<CheckCircle2 className="w-4 h-4" />} value={production?.totalMeetings ?? 0} label="RDV ce mois" tone="emerald" />
                <StatPill icon={<CalendarDays className="w-4 h-4" />} value={production?.workedCallDays ?? production?.executedDays ?? 0} label="Jours avec appels" tone="amber" />
            </div>

            {recentActions.length === 0 ? (
                <div className="space-y-4">
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center">
                        <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-sm font-medium text-slate-700">Aucune activité opérationnelle</p>
                    </div>
                    {AdministrativeActivityTimeline}
                </div>
            ) : (
                <div className="space-y-3">
                    {Object.entries(actionsByDay).map(([day, actions], index) => (
                        <DayBlock
                            key={day}
                            dateKey={day}
                            calls={toNormalizedCalls(actions)}
                            statusOrder={statusOrder}
                            resultMeta={resultMeta}
                            defaultOpen={index === 0}
                            renderCallExtra={(call) => {
                                const sdr = sdrByCallId.get(call.id);
                                return sdr ? (
                                    <span className="flex items-center gap-1 text-[11px] font-semibold text-primary-600">
                                        <UserIcon className="w-3 h-3" />
                                        {sdr}
                                    </span>
                                ) : null;
                            }}
                        />
                    ))}
                    {AdministrativeActivityTimeline}
                </div>
            )}
        </div>
    );

    const SdrFeedbackTab = (
        <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h3 className="text-base font-bold text-slate-900">Avis SDR</h3>
                    <p className="text-sm text-slate-500 mt-0.5">
                        Ressentis quotidiens liés aux missions de ce client.
                    </p>
                </div>
                <Link
                    href="/manager/sdr-feedback"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-primary-200 hover:text-primary-600"
                >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Tous les avis
                </Link>
            </div>

            {sdrFeedback.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center">
                    <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-700">Aucun avis SDR pour ce client</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {sdrFeedback.map((feedback) => {
                        const missionNames = Array.from(new Set([
                            ...(feedback.mission ? [feedback.mission.name] : []),
                            ...feedback.missions.map((item) => item.mission.name),
                        ]));
                        return (
                            <div key={feedback.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-sm font-bold">
                                            {(feedback.sdr.name || feedback.sdr.email)[0]?.toUpperCase()}
                                        </div>
                                        <div>
                                            <p className="text-sm font-semibold text-slate-900">
                                                {feedback.sdr.name || feedback.sdr.email}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {missionNames.join(" · ") || "Mission non renseignée"}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        {feedback.score != null && (
                                            <Badge
                                                variant={feedback.score >= 4 ? "success" : feedback.score <= 2 ? "danger" : "warning"}
                                                className="font-bold"
                                            >
                                                {feedback.score}/5
                                            </Badge>
                                        )}
                                        <p className="text-[10px] text-slate-400 mt-1">{formatRelative(feedback.submittedAt)}</p>
                                    </div>
                                </div>
                                <div className="mt-3">
                                    <DailyReportBody item={feedback} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );

    /**
     * "Accès et interlocuteurs" — the two tabs merged (TC-0029). The same person
     * was routinely both a portal user and an interlocuteur, so splitting them
     * meant checking two tabs to answer one question. Each row carries the badge
     * that says which profile it is.
     */
    const AccessAndContactsTab = (
        <div className="space-y-6">
            {InterlocuteursTab}
            {AccessTab}
        </div>
    );

    const SuiviTab = (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl<SuiviView>
                    ariaLabel="Vue du suivi"
                    size="sm"
                    value={suiviView}
                    onChange={setSuiviView}
                    options={[
                        { value: "sessions", label: "Sessions & CR", count: sessions.length || undefined },
                        { value: "activite", label: "Appels" },
                        { value: "avis", label: "Avis SDR", count: sdrFeedback.length || undefined },
                        { value: "performance", label: "Performance" },
                    ]}
                />
                <button
                    type="button"
                    onClick={() => setBilanOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink-2 transition-colors hover:bg-surface-2"
                >
                    <FileText className="h-3.5 w-3.5" aria-hidden /> Bilan de la semaine
                </button>
            </div>

            {suiviView === "sessions" && <ClientSessionsPanel clientId={client.id} />}
            {suiviView === "activite" && ActivityTab}
            {suiviView === "avis" && SdrFeedbackTab}
            {suiviView === "performance" && (
                <ClientAnalyticsPanel clientId={client.id} missionIds={missions.map((m) => m.id)} />
            )}

            <WeeklyBilanModal
                clientId={client.id}
                clientName={client.name}
                isOpen={bilanOpen}
                onClose={() => setBilanOpen(false)}
            />
        </div>
    );

    const tabDef = [
        { id: "missions", label: "Missions", icon: <Target className="w-3.5 h-3.5" />, badge: missions.length || undefined },
        { id: "suivi", label: "Suivi", icon: <Activity className="w-3.5 h-3.5" /> },
        {
            id: "acces",
            label: "Contacts & accès",
            icon: <ShieldCheck className="w-3.5 h-3.5" />,
            badge: (usersList.length + interlocuteurs.length) || undefined,
        },
        {
            id: "fiche",
            label: "Fiche",
            icon: <Building2 className="w-3.5 h-3.5" />,
            badge: onboardingTotal > 0 && !onboardingComplete ? `${onboardingDoneCount}/${onboardingTotal}` : undefined,
        },
    ];

    return (
        <>
            <Drawer
                isOpen={isOpen}
                onClose={onClose}
                size="full"
                showCloseButton={false}
                ariaLabel={`Client ${client.name}`}
                bodyClassName="p-0"
                className={isExpanded ? "!max-w-[95vw]" : "!max-w-[1180px]"}
            >
                {activeMissionId ? (
                    /* Drill-down: the mission workspace takes over the drawer body */
                    <div className="flex h-full flex-col">
                        <DrawerHeader
                            onClose={onClose}
                            title={missions.find((m) => m.id === activeMissionId)?.name ?? "Mission"}
                            left={
                                <button
                                    type="button"
                                    onClick={() => openMission(null)}
                                    className="inline-flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-1 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                >
                                    <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-180" />
                                    <span className="truncate">{client.name}</span>
                                </button>
                            }
                        />

                        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30 drawer-scrollbar">
                            <MissionWorkspace
                                // Remount per mission: the workspace holds a lot of
                                // per-mission state (strategy drafts, templates).
                                key={activeMissionId}
                                missionId={activeMissionId}
                                onBack={() => openMission(null)}
                                onMissionMutated={() => {
                                    queryClient.invalidateQueries({
                                        queryKey: clientDetailQueryKey(client.id),
                                    });
                                    queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
                                }}
                                activeTab={activeMissionTab}
                                onTabChange={changeMissionTab}
                                isExpanded={isExpanded}
                                onToggleExpand={toggleExpanded}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="flex h-full flex-col">
                        {Header}

                        {/* Vitals: pace of the month and the next deadline */}
                        <div className="flex flex-wrap items-start gap-x-10 gap-y-4 border-b border-slate-100 bg-white px-6 py-4">
                            <Vital
                                label="Jours travaillés · mois"
                                hint={
                                    <div
                                        className="h-1 w-28 overflow-hidden rounded-full bg-slate-100"
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={paceBarPct}
                                        aria-label="Avancement du mois"
                                    >
                                        <div className="h-full rounded-full bg-primary-500" style={{ width: `${paceBarPct}%` }} />
                                    </div>
                                }
                            >
                                {detailLoading ? "—" : workedDays}
                                <span className="font-normal text-slate-400"> / {detailLoading ? "—" : plannedDays ?? "—"}</span>
                            </Vital>
                            <Vital label="RDV · mois">{detailLoading ? "—" : production?.totalMeetings ?? 0}</Vital>
                            <Vital label="Appels · mois">{detailLoading ? "—" : production?.totalCalls ?? 0}</Vital>
                            <Vital
                                label="Prochaine fin de mission"
                                tone={nextMissionEnd ? (nextMissionEnd.days < 0 ? "bad" : nextMissionEnd.days <= 30 ? "warn" : undefined) : undefined}
                                hint={nextMissionEnd ? <span className="block max-w-[200px] truncate">{nextMissionEnd.mission.name}</span> : undefined}
                            >
                                {nextMissionEnd
                                    ? nextMissionEnd.days < 0
                                        ? "Échue"
                                        : nextMissionEnd.days === 0
                                        ? "Aujourd’hui"
                                        : `Dans ${nextMissionEnd.days} j`
                                    : "—"}
                            </Vital>
                            <Vital label="Accès portail">{detailLoading ? "—" : usersList.length}</Vital>
                        </div>

                        <div className="sticky top-0 z-10 px-6 bg-white border-b border-slate-100">
                            <Tabs
                                tabs={tabDef}
                                activeTab={activeTab}
                                onTabChange={(id) => setActiveTab(id as TabId)}
                            />
                        </div>

                        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30 drawer-scrollbar">
                            {activeTab === "missions" && MissionsTab}
                            {activeTab === "suivi" && SuiviTab}
                            {activeTab === "acces" && AccessAndContactsTab}
                            {activeTab === "fiche" && OverviewTab}
                        </div>
                    </div>
                )}
            </Drawer>

            {/* ?bilan=<week> (link of the weekly-bilan to-do) opens that week's bilan */}
            <WeeklyBilanFromUrl clientId={client.id} clientName={client.name} />

            <ConfirmModal
                isOpen={showDeleteConfirm}
                onClose={() => !isDeleting && setShowDeleteConfirm(false)}
                onConfirm={handleDeleteConfirm}
                title="Supprimer le client"
                message={`Êtes-vous sûr de vouloir supprimer "${client.name}" ? Cette action supprimera définitivement le client et toutes les données associées (missions, campagnes, onboarding, utilisateurs liés, etc.) et ne peut pas être annulée.`}
                confirmText="Supprimer définitivement"
                cancelText="Annuler"
                variant="danger"
                isLoading={isDeleting}
            />

            <NewMissionDialog
                isOpen={showNewMission}
                onClose={() => setShowNewMission(false)}
                onCreated={(missionId) => {
                    setShowNewMission(false);
                    queryClient.invalidateQueries({ queryKey: clientDetailQueryKey(client.id) });
                    queryClient.invalidateQueries({ queryKey: CLIENTS_QUERY_KEY });
                    if (missionId) openMission(missionId);
                }}
            />

            <ScriptModal
                mission={scriptModalMission}
                onOpenFull={() => {
                    if (scriptModalMission) openMission(scriptModalMission.id, "strategy");
                }}
                onClose={() => setScriptModalMission(null)}
            />
        </>
    );
}

// ============================================================================
// MISSION ROW (inline status/script popover)
// ============================================================================

function MissionRow({
    mission,
    isLast,
    onOpen,
    onStatusChange,
    onScriptClick,
}: {
    mission: MissionLite;
    isLast: boolean;
    onOpen: (tab?: string) => void;
    onStatusChange: (next: MissionStatusValue) => Promise<void>;
    onScriptClick: () => void;
}) {
    const cfg = MISSION_STATUS_CONFIG[mission.status];
    const statusToneMap: Record<MissionStatusValue, "success" | "warning" | "info" | "default" | "danger"> = {
        DRAFT: "default",
        ACTIVE: "success",
        PAUSED: "warning",
        COMPLETED: "info",
        ARCHIVED: "default",
    };
    const iconMap: Record<MissionStatusValue, ReactNode> = {
        DRAFT: <FileText className="w-3.5 h-3.5" />,
        ACTIVE: <PlayCircle className="w-3.5 h-3.5" />,
        PAUSED: <PauseCircle className="w-3.5 h-3.5" />,
        COMPLETED: <FileCheck2 className="w-3.5 h-3.5" />,
        ARCHIVED: <Archive className="w-3.5 h-3.5" />,
    };

    const [moreOpen, setMoreOpen] = useState(false);
    const moreRef = useRef<HTMLButtonElement | null>(null);

    const running = mission.status === "ACTIVE" || mission.status === "PAUSED";
    const daysLeft = mission.endDate ? daysUntil(mission.endDate) : null;
    const endLabel =
        mission.endDate === null || mission.endDate === undefined
            ? null
            : running && daysLeft !== null && daysLeft < 0
            ? `Échue le ${new Date(mission.endDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })}`
            : running && daysLeft !== null && daysLeft <= 30
            ? `Fin dans ${daysLeft} j`
            : `Fin le ${new Date(mission.endDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}`;
    const endTone =
        running && daysLeft !== null && daysLeft < 0 ? "text-red-600" : running && daysLeft !== null && daysLeft <= 30 ? "text-amber-600" : "text-slate-500";

    return (
        <div
            role="button"
            tabIndex={0}
            onClick={() => onOpen()}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen();
                }
            }}
            aria-label={`Ouvrir la mission ${mission.name}`}
            className={
                "group flex items-center gap-4 px-5 py-4 cursor-pointer hover:bg-slate-50/60 transition-colors " +
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 " +
                (isLast ? "" : "border-b border-slate-100")
            }
        >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                mission.status === "ACTIVE"
                    ? "bg-emerald-50 text-emerald-600"
                    : mission.status === "PAUSED"
                    ? "bg-amber-50 text-amber-600"
                    : mission.status === "COMPLETED"
                    ? "bg-blue-50 text-blue-600"
                    : "bg-slate-100 text-slate-500"
            }`}>
                {iconMap[mission.status]}
            </div>

            <div className="flex-1 min-w-0">
                <span className="block truncate text-left text-sm font-semibold text-slate-900 transition-colors group-hover:text-primary-600">
                    {mission.name}
                </span>
                {mission.objective && (
                    <p className="text-xs text-slate-500 truncate mt-0.5">{mission.objective}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
                    {endLabel && (
                        <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", endTone)}>
                            <CalendarDays className="w-3 h-3" aria-hidden />
                            {endLabel}
                        </span>
                    )}
                    {mission._count?.campaigns !== undefined && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                            <FileText className="w-2.5 h-2.5" />
                            {mission._count.campaigns} campagne{(mission._count.campaigns || 0) > 1 ? "s" : ""}
                        </span>
                    )}
                    {mission._count?.lists !== undefined && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                            <Inbox className="w-2.5 h-2.5" />
                            {mission._count.lists} liste{(mission._count.lists || 0) > 1 ? "s" : ""}
                        </span>
                    )}
                    {mission._count?.sdrAssignments !== undefined && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                            <Users className="w-2.5 h-2.5" />
                            {mission._count.sdrAssignments} SDR{(mission._count.sdrAssignments || 0) > 1 ? "s" : ""}
                        </span>
                    )}
                </div>
            </div>

            {/* Row controls: these act on the mission, they don't open it */}
            <div
                className="flex items-center gap-4"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
            >
            {/* Status inline edit */}
            <InlineSelect
                value={mission.status}
                asPill
                options={(Object.keys(MISSION_STATUS_CONFIG) as MissionStatusValue[]).map((s) => ({
                    value: s,
                    label: MISSION_STATUS_CONFIG[s].label,
                    tone: statusToneMap[s] as "success" | "warning" | "info" | "default" | "danger",
                    icon: iconMap[s],
                }))}
                onSave={(v) => onStatusChange(v as MissionStatusValue)}
            />

            {/* Script action */}
            <button
                onClick={onScriptClick}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-medium hover:bg-primary-50 hover:text-primary-700 hover:border-primary-200 transition-colors"
            >
                <FileText className="w-3.5 h-3.5" />
                Script
            </button>

            {/* More menu */}
            <button
                ref={moreRef}
                onClick={() => setMoreOpen((v) => !v)}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Plus d’actions"
            >
                <MoreHorizontal className="w-4 h-4" />
            </button>

            <PopoverPanel
                open={moreOpen}
                onClose={() => setMoreOpen(false)}
                anchor={moreRef}
                width={220}
                align="end"
            >
                <div className="py-1">
                    <button
                        type="button"
                        onClick={() => {
                            setMoreOpen(false);
                            onOpen();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    >
                        <ExternalLink className="w-4 h-4 text-slate-400" />
                        Ouvrir la mission
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMoreOpen(false);
                            onOpen("equipe");
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    >
                        <UserCog className="w-4 h-4 text-slate-400" />
                        Équipe & campagnes
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setMoreOpen(false);
                            onOpen("strategy");
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    >
                        <FileText className="w-4 h-4 text-slate-400" />
                        Stratégie & scripts
                    </button>
                    <div className="border-t border-slate-100 my-1" />
                    <button
                        type="button"
                        onClick={() => {
                            setMoreOpen(false);
                            onOpen("general");
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                    >
                        <TrendingUp className="w-4 h-4 text-slate-400" />
                        Insights de la mission
                    </button>
                </div>
            </PopoverPanel>
            </div>
        </div>
    );
}

// ============================================================================
// SCRIPT MODAL (popover-style complex edit — routes to campaign UI)
// ============================================================================

function ScriptModal({
    mission,
    onClose,
    onOpenFull,
}: {
    mission: MissionLite | null;
    onClose: () => void;
    /** Jump from the quick script editor into the full mission workspace. */
    onOpenFull?: () => void;
}) {
    const { success, error: showError } = useToast();
    const [scriptDraft, setScriptDraft] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    const { data: campaigns = [], isLoading } = useQuery({
        queryKey: ["mission-campaigns-for-script-modal", mission?.id ?? "none"],
        queryFn: async () => {
            const res = await fetch(`/api/campaigns?missionId=${mission!.id}`);
            const json = await res.json();
            if (!json.success || !Array.isArray(json.data)) {
                throw new Error(json.error || "Impossible de charger les scripts");
            }
            return json.data as Array<{
                id: string;
                isActive: boolean;
                script: string | null;
                _count?: { actions?: number };
            }>;
        },
        enabled: !!mission?.id,
        staleTime: 30_000,
    });

    const targetCampaign = (campaigns.length > 0
        ? [...campaigns].sort((a, b) => {
              const activeDelta = Number(b.isActive) - Number(a.isActive);
              if (activeDelta !== 0) return activeDelta;
              const aActions = a._count?.actions ?? 0;
              const bActions = b._count?.actions ?? 0;
              return bActions - aActions;
          })[0]
        : null) as { id: string; script: string | null } | null;

    useEffect(() => {
        setScriptDraft(targetCampaign?.script ?? "");
    }, [targetCampaign?.id, targetCampaign?.script]);

    const saveScript = async () => {
        if (!targetCampaign) return;
        setIsSaving(true);
        try {
            const res = await fetch(`/api/campaigns/${targetCampaign.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ script: scriptDraft }),
            });
            const json = await res.json();
            if (!json.success) {
                showError("Erreur", json.error || "Impossible de sauvegarder le script");
                return;
            }
            success("Script mis à jour", "Le script actif de la mission a été sauvegardé");
        } catch {
            showError("Erreur", "Impossible de sauvegarder le script");
        } finally {
            setIsSaving(false);
        }
    };

    // Safe here: every hook above has already run on this render.
    if (!mission) return null;

    return (
        <Modal
            isOpen={!!mission}
            onClose={onClose}
            title={`Script · ${mission.name}`}
            description="Edition directe du script principal de la mission"
            size="lg"
        >
            {isLoading ? (
                <div className="py-8 text-center text-sm text-slate-500">Chargement du script...</div>
            ) : !targetCampaign ? (
                <div className="text-center py-8">
                    <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                    <p className="text-sm font-medium text-slate-700">
                        Aucun script disponible pour cette mission
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                        Créez d’abord une campagne active depuis la mission pour initialiser un script.
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            onClose();
                            onOpenFull?.();
                        }}
                        className="inline-flex items-center gap-1.5 mt-4 px-3 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-sm font-medium transition-colors"
                    >
                        <Plus className="w-4 h-4" /> Créer une campagne
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <textarea
                            value={scriptDraft}
                            onChange={(e) => setScriptDraft(e.target.value)}
                            className="w-full min-h-[320px] rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-200 focus:border-primary-300"
                            placeholder="Ecrivez le script principal de cette mission..."
                        />
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                        <Button variant="ghost" onClick={onClose} disabled={isSaving}>Fermer</Button>
                        <Button variant="primary" onClick={saveScript} disabled={isSaving}>
                            {isSaving ? "Enregistrement..." : "Enregistrer"}
                        </Button>
                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onOpenFull?.();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-sm font-medium transition-colors"
                        >
                            <Settings2 className="w-4 h-4" />
                            Ouvrir la mission
                        </button>
                    </div>
                </div>
            )}
        </Modal>
    );
}

// ============================================================================
// ENGAGEMENT SECTION (inline-editable + create + renew)
// ============================================================================

function EngagementSection({
    engagement,
    clientId,
    onChanged,
}: {
    engagement: ClientEngagementInsights | null;
    clientId: string;
    onChanged: () => void;
}) {
    const { success, error: showError } = useToast();
    const [modal, setModal] = useState<null | "create" | "renew">(null);

    const saveEngagementField = async (patch: Record<string, unknown>) => {
        if (!engagement) return;
        const res = await fetch(`/api/billing/engagements/${engagement.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
        });
        const json = await res.json();
        if (!json.success) {
            showError("Erreur", json.error || "Impossible de mettre à jour l’engagement");
            throw new Error(json.error);
        }
        success("Engagement mis à jour", "Modifications enregistrées");
        onChanged();
    };

    const offerName = engagement?.offreTarif?.nom ?? "—";

    return (
        <>
            <SectionCard
                title="Engagement"
                icon={<Receipt className="w-3.5 h-3.5" />}
                action={
                    engagement ? (
                        <button
                            onClick={() => setModal("renew")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 text-xs font-medium transition-colors"
                        >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Renouveler
                        </button>
                    ) : null
                }
            >
                {!engagement ? (
                    <div className="text-center py-6">
                        <Receipt className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-sm text-slate-600">Aucun engagement pour ce client.</p>
                        <button
                            onClick={() => setModal("create")}
                            className="inline-flex items-center gap-1.5 mt-3 px-3 py-2 rounded-lg bg-primary-600 text-white text-sm font-medium hover:bg-primary-700 transition-colors"
                        >
                            <Plus className="w-4 h-4" /> Créer un engagement
                        </button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* Top row: offer + status + dates */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3">
                            <div>
                                <p className="text-xs text-slate-500">Offre</p>
                                <p className="mt-0.5 text-sm font-medium text-slate-900 truncate">{offerName}</p>
                            </div>
                            <div>
                                <p className="text-xs text-slate-500 mb-1">Statut</p>
                                <InlineSelect
                                    value={engagement.statut}
                                    asPill
                                    options={ENGAGEMENT_STATUT_OPTIONS}
                                    onSave={(v) => saveEngagementField({ statut: v })}
                                />
                            </div>
                            <div>
                                <p className="text-xs text-slate-500">Durée</p>
                                <p className="mt-0.5 text-sm font-medium text-slate-900 tabular-nums">
                                    {engagement.dureeMois} mois
                                </p>
                            </div>
                            <div>
                                <p className="text-xs text-slate-500">Période</p>
                                <p className="mt-0.5 text-sm font-medium text-slate-900 tabular-nums">
                                    {formatDate(engagement.debut)} → {formatDate(engagement.fin)}
                                </p>
                            </div>
                        </div>

                        {/* Pricing overrides */}
                        <div className="grid grid-cols-2 gap-x-6 gap-y-3 pt-3 border-t border-slate-100">
                            <InlineText
                                label={`Fixe mensuel (défaut ${formatEuro(engagement.offreTarif?.fixeMensuel)})`}
                                value={toNumber(engagement.fixeOverride)?.toString() ?? ""}
                                type="number"
                                placeholder={formatEuro(engagement.offreTarif?.fixeMensuel)}
                                onSave={(v) =>
                                    saveEngagementField({ fixeOverride: v.trim() === "" ? null : Number(v) })
                                }
                            />
                            <InlineText
                                label={`Prix par RDV (défaut ${formatEuro(engagement.offreTarif?.prixParRdv)})`}
                                value={toNumber(engagement.rdvOverride)?.toString() ?? ""}
                                type="number"
                                placeholder={formatEuro(engagement.offreTarif?.prixParRdv)}
                                onSave={(v) =>
                                    saveEngagementField({ rdvOverride: v.trim() === "" ? null : Number(v) })
                                }
                            />
                        </div>

                        {/* Terms */}
                        <div className="grid grid-cols-1 gap-3 pt-3 border-t border-slate-100">
                            <InlineText
                                label="Conditions de renouvellement"
                                value={engagement.renouvellement || ""}
                                placeholder="Tacite reconduction, préavis, etc."
                                multiline
                                onSave={(v) => saveEngagementField({ renouvellement: v })}
                                valueClassName="!whitespace-pre-wrap !text-slate-700 !font-normal leading-relaxed"
                            />
                            <InlineText
                                label="Pénalité de résiliation"
                                value={engagement.penaliteResiliation || ""}
                                placeholder="Conditions de résiliation anticipée"
                                multiline
                                onSave={(v) => saveEngagementField({ penaliteResiliation: v })}
                                valueClassName="!whitespace-pre-wrap !text-slate-700 !font-normal leading-relaxed"
                            />
                        </div>
                    </div>
                )}
            </SectionCard>

            <EngagementModal
                mode={modal}
                clientId={clientId}
                engagement={engagement}
                onClose={() => setModal(null)}
                onSaved={() => {
                    setModal(null);
                    onChanged();
                }}
            />
        </>
    );
}

function EngagementModal({
    mode,
    clientId,
    engagement,
    onClose,
    onSaved,
}: {
    mode: null | "create" | "renew";
    clientId: string;
    engagement: ClientEngagementInsights | null;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { success, error: showError } = useToast();
    const [offreTarifId, setOffreTarifId] = useState("");
    const [dureeMois, setDureeMois] = useState(3);
    const [debut, setDebut] = useState(() => new Date().toISOString().slice(0, 10));
    const [isSaving, setIsSaving] = useState(false);

    const { data: offres = [] } = useQuery({
        queryKey: ["billing", "offres", "selectable"],
        queryFn: async () => {
            const res = await fetch("/api/billing/offres");
            const json = await res.json();
            if (!json.success || !Array.isArray(json.data)) return [];
            return json.data as Array<{ id: string; nom: string; fixeMensuel: number; prixParRdv: number }>;
        },
        enabled: mode === "create",
        staleTime: 60_000,
    });

    useEffect(() => {
        // Reset form each time the modal opens
        if (mode) {
            setDureeMois(mode === "renew" ? engagement?.dureeMois ?? 3 : 3);
            setDebut(new Date().toISOString().slice(0, 10));
            setOffreTarifId("");
        }
    }, [mode, engagement?.dureeMois]);

    const submit = async () => {
        setIsSaving(true);
        try {
            if (mode === "create") {
                if (!offreTarifId) {
                    showError("Offre requise", "Sélectionnez une offre tarifaire");
                    return;
                }
                const res = await fetch("/api/billing/engagements", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ clientId, offreTarifId, dureeMois, debut }),
                });
                const json = await res.json();
                if (!json.success) {
                    showError("Erreur", json.error || "Impossible de créer l’engagement");
                    return;
                }
                success("Engagement créé", "Le nouvel engagement a été enregistré");
                onSaved();
            } else if (mode === "renew" && engagement) {
                const res = await fetch(`/api/billing/engagements/${engagement.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ nouveauDebut: debut, nouvelleDureeMois: dureeMois }),
                });
                const json = await res.json();
                if (!json.success) {
                    showError("Erreur", json.error || "Impossible de renouveler l’engagement");
                    return;
                }
                success("Engagement renouvelé", "Les nouvelles dates ont été enregistrées");
                onSaved();
            }
        } catch {
            showError("Erreur", "Une erreur est survenue");
        } finally {
            setIsSaving(false);
        }
    };

    const durationOptions = [1, 2, 3, 6, 9, 12, 18, 24, 36];

    return (
        <Modal
            isOpen={!!mode}
            onClose={onClose}
            title={mode === "renew" ? "Renouveler l’engagement" : "Créer un engagement"}
            description={
                mode === "renew"
                    ? "Définissez la nouvelle date de début et la durée."
                    : "Choisissez une offre tarifaire, la durée et la date de début."
            }
            size="md"
        >
            <div className="space-y-4">
                {mode === "create" && (
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">Offre tarifaire</label>
                        <select
                            value={offreTarifId}
                            onChange={(e) => setOffreTarifId(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-200 focus:border-primary-300"
                        >
                            <option value="">Sélectionner une offre…</option>
                            {offres.map((o) => (
                                <option key={o.id} value={o.id}>
                                    {o.nom} · {Number(o.fixeMensuel).toLocaleString("fr-FR")} € / mois
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">Date de début</label>
                        <DatePicker value={debut} onChange={setDebut} />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1.5">Durée (mois)</label>
                        <select
                            value={String(dureeMois)}
                            onChange={(e) => setDureeMois(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-200 focus:border-primary-300"
                        >
                            {durationOptions.map((m) => (
                                <option key={m} value={m}>
                                    {m} mois
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                    <Button variant="ghost" onClick={onClose} disabled={isSaving}>
                        Annuler
                    </Button>
                    <Button variant="primary" onClick={submit} disabled={isSaving}>
                        {isSaving
                            ? "Enregistrement…"
                            : mode === "renew"
                            ? "Renouveler"
                            : "Créer l’engagement"}
                    </Button>
                </div>
            </div>
        </Modal>
    );
}

export default ClientDrawer;
