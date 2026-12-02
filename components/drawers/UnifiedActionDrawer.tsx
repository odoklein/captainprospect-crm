"use client";

import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Drawer, Button, Badge, Select, useToast, TextSkeleton, ListSkeleton, DateTimePicker, Modal } from "@/components/ui";
import { ACTION_RESULT_LABELS, type ActionResult } from "@/lib/types";
import {
    Building2,
    User,
    Phone,
    Mail,
    Globe,
    Linkedin,
    MapPin,
    Users,
    Copy,
    ExternalLink,
    Clock,
    CheckCircle,
    AlertCircle,
    Loader2,
    PhoneCall,
    Send,
    MessageSquare,
    History,
    ChevronRight,
    Pencil,
    Save,
    X,
    Calendar,
    Plus,
    Trash2,
    RefreshCw,
    FileText,
    ChevronDown,
    ChevronUp,
    PhoneMissed,
    ThumbsUp,
    PhoneOff,
    CalendarX,
    Ban,
    RotateCcw,
    Check,
    Info,
    Video,
    UserX,
    XCircle,
    ScrollText,
    MessageSquareText,
} from "lucide-react";
import { AiMark } from "@/components/ui/AiMark";
import { AlloCallPickerModal } from "@/components/sdr/AlloCallPickerModal";
import { BookingDrawer } from "@/components/sdr/BookingDrawer";
import { AbsentRdvAlert, ABSENT_RDV_ALERT_QUERY_KEY } from "@/components/sdr/AbsentRdvAlert";
import { ContactDrawer } from "./ContactDrawer";
import { NewProspectDialog, type ProspectSubmissionContext } from "@/components/prospect-submissions/NewProspectDialog";
import { PROSPECT_SOURCE_LABELS, type ProspectOrigin } from "@/lib/prospect-submissions/types";
import { GooglePhoneSuggestion } from "@/components/enrichment/GooglePhoneSuggestion";
import { CompanyAiEnrichment } from "@/components/enrichment/CompanyAiEnrichment";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/utils";
import { getGoogleMapsUrl } from "@/lib/google-maps";

interface ExclusionDetail {
    id: string;
    target: "COMPANY" | "CONTACT";
    reason: string;
    createdAt: string;
    expiresAt: string | null;
    createdByName: string | null;
}
import { ExclusionBanner } from "@/components/exclusions/ExclusionBadge";
import { ExcludeDialog, type ExcludePayload } from "@/components/exclusions/ExcludeDialog";
import {
    ExclusionActionPanel,
    EMPTY_EXCLUSION_PANEL,
    type ExclusionPanelState,
} from "@/components/exclusions/ExclusionActionPanel";
import { hasUsablePhone } from "@/lib/phone-utils";
import {
    sdrUnifiedDrawerCompanyKey,
    sdrUnifiedDrawerContactKey,
    sdrUnifiedDrawerActionsKey,
    sdrUnifiedDrawerCampaignsKey,
    sdrUnifiedDrawerStatusConfigKey,
    sdrClientBookingKey,
    sdrUnifiedDrawerMailboxesKey,
    sdrUnifiedDrawerTemplatesKey,
} from "@/lib/query-keys";
import { trackLeadView, trackActionLogged, trackEmailSent } from "@/lib/openreplay/events";
import { openReplayTracker } from "@/lib/openreplay/tracker";
import { ProspectIdentity } from "@/components/sdr/workspace/ProspectIdentity";
import { AccountMap } from "@/components/sdr/workspace/AccountMap";
import { callbackCodesForUi, resolveCallbackEnum } from "@/lib/callbacks/codes";
import { ActivityTimeline, actionsToEvents } from "@/components/sdr/workspace/ActivityTimeline";
import { companyHeadcountText, companyRevenueText } from "@/lib/sdr-queue/company-facets";
import { isCallActive, useSoftphone } from "@/components/telephony/SoftphoneProvider";
import { SmsThread } from "@/components/messaging/SmsThread";
import { ResultPicker } from "./ResultPicker";
import { ProspectCallStrip } from "./ProspectCallStrip";
import { ProspectFiche, HistoryFold, phoneFact, type FicheFact } from "./ProspectFiche";
import { PaneTabs } from "./PaneTabs";
import type { ScriptVars } from "@/lib/sdr-queue/script-fill";
import { labelPhones, phoneKeyOf, standardHint, type LabelledPhone } from "@/lib/sdr-queue/phone-labels";
import { Kbd } from "@/components/ui/Kbd";

/** Latest actions loaded in the drawer history (the Fil d’activité says "N+" when capped). */
const ACTIONS_HISTORY_LIMIT = 50;


// ============================================
// TYPES
// ============================================

interface Contact {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    additionalPhones?: string[] | null;
    additionalEmails?: string[] | null;
    title: string | null;
    linkedin: string | null;
    status: "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";
    companyId: string;
    customData?: Record<string, unknown> | null;
}

interface Company {
    email?: string | null;
    id: string;
    name: string;
    industry: string | null;
    country: string | null;
    website: string | null;
    size: string | null;
    phone: string | null;
    status: "INCOMPLETE" | "PARTIAL" | "ACTIONABLE";
    contacts: Contact[];
    _count?: { contacts: number };
    customData?: Record<string, unknown> | null;
}

interface ClientInterlocuteur {
    id: string; firstName: string; lastName: string; title?: string;
    emails: Array<{ value: string; label: string; isPrimary: boolean }>;
    phones: Array<{ value: string; label: string; isPrimary: boolean }>;
    bookingLinks: Array<{ label: string; url: string; durationMinutes: number }>;
    isActive: boolean;
}

interface UnifiedActionDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    contactId: string | null;
    companyId: string;
    missionId?: string;
    missionName?: string;
    clientBookingUrl?: string;
    clientInterlocuteurs?: ClientInterlocuteur[];
    /** Commercial owning the list this target belongs to (or the mission default).
     *  Passed straight to BookingDrawer so only that calendar shows, the rest
     *  staying collapsed behind "Autres calendriers". */
    preferredInterlocuteurId?: string | null;
    /** Every commercial sharing that list, primary first (see lib/lists/commercials). */
    preferredInterlocuteurIds?: string[] | null;
    /** Result preselected when the drawer opens (e.g. "MEETING_BOOKED" from a callback's "RDV pris"). */
    initialResult?: string;
    onActionRecorded?: () => void;
    /** A contact/company was added from the drawer: refresh the queue without counting an action. */
    onProspectAdded?: () => void;
    /** Open another company's sheet (e.g. the existing row a duplicate check points to). */
    onOpenCompany?: (companyId: string, contactId?: string | null) => void;
    onValidateAndNext?: () => void;
    onContactSelect?: (contactId: string) => void;
    onBookingDialogOpenChange?: (isOpen: boolean) => void;
    /** When the Allo call-picker modal opens, parent can hide overlapping UI (e.g. ScriptCompanionDrawer). */
    onAlloDialogOpenChange?: (isOpen: boolean) => void;
    /** The integrated-phone call this drawer qualifies: the saved outcome is linked to it exactly. */
    telephonyCallId?: string | null;
    enableGooglePhoneLookup?: boolean;
    /** AI web-search panel for incomplete company sheets. Defaults to the value of enableGooglePhoneLookup (same SDR pages). */
    enableCompanyAiEnrichment?: boolean;
    /** Context block shown above the history (e.g. the RDV summary when opened from an
     *  absent RDV). When set, the drawer reads summary → history → action, the
     *  contact/company sheet moving below the action form. */
    summary?: ReactNode;
    /**
     * Docked beside the list (Appeler) instead of over it: no backdrop, tabs
     * Appel / Fiche / Script, the result first with its save button pinned.
     */
    docked?: boolean;
    /**
     * Content of the « Script » tab (docked only), e.g. <ScriptCompanionContent />.
     * A function receives the prospect on screen, to fill {prénom}, {société}…
     */
    script?: ReactNode | ((vars: ScriptVars) => ReactNode);

}

interface AlloCallItem {
    id: string;
    from: string;
    to: string;
    duration: number;
    direction: "INBOUND" | "OUTBOUND";
    outcome?: string;
    summary?: string;
    recording_url?: string;
    transcript?: Array<{ source: string; text: string }>;
    created_at?: string;
    start_time?: string | number;
    /** Champs bruts API WithAllo (liste) */
    from_number?: string;
    to_number?: string;
    start_date?: string;
    call_summary?: string;
    transcription?: string;
}

// ============================================
// CONSTANTS
// ============================================

const STATUS_CONFIG = {
    PARTIAL: {
        label: "Partiel",
        color: "text-amber-600",
        bg: "bg-amber-50",
        border: "border-amber-200",
        dot: "bg-amber-400",
        icon: Clock,
    },
    ACTIONABLE: {
        label: "Contact Qualifié",
        color: "text-emerald-600",
        bg: "bg-emerald-50",
        border: "border-emerald-200",
        dot: "bg-emerald-400",
        icon: CheckCircle,
    },
};

const RELANCE_HOVER_HINT = "Rappel demandé.\n\nLe prospect attend ton appel\nIl y a un signal d’intérêt";
const RAPPEL_HOVER_HINT = "Rappel à faire.\n\nLe prospect n’a pas encore été joint\nC’est un rappel logistique, pas commercial";
const HORS_CIBLE_HOVER_HINT = "Prospect hors des critères de ciblage.\n\nSecteur non pertinent\nTaille / structure incompatible\nPas dans les critères de qualification";
const MIN_NOTE_LENGTH_FOR_AI_RESUME = 5;

const getStatusHoverHint = (code: string, label?: string | null): string | undefined => {
    const haystack = `${code} ${label ?? ""}`.toUpperCase();
    if (haystack.includes("HORS_CIBLE") || haystack.includes("HORS CIBLE")) return HORS_CIBLE_HOVER_HINT;
    if (haystack.includes("RELANCE")) return RELANCE_HOVER_HINT;
    if (haystack.includes("RAPPEL")) return RAPPEL_HOVER_HINT;
    return undefined;
};

// Result chip definitions — icon + semantic color grouping
const RESULT_CHIP_CONFIG: Record<
    string,
    {
        label: string;
        icon: React.ElementType;
        bg: string;
        text: string;
        border: string;
        dot: string;
        selectedBg: string;
        selectedText: string;
        selectedBorder: string;
    }
> = {
    NO_RESPONSE: {
        label: "Pas de réponse",
        icon: PhoneMissed,
        bg: "bg-slate-50",
        text: "text-slate-600",
        border: "border-slate-200",
        dot: "bg-slate-400",
        selectedBg: "bg-slate-100",
        selectedText: "text-slate-800",
        selectedBorder: "border-slate-400",
    },
    BAD_CONTACT: {
        label: "Mauvais contact",
        icon: PhoneOff,
        bg: "bg-red-50",
        text: "text-red-600",
        border: "border-red-200",
        dot: "bg-red-400",
        selectedBg: "bg-red-100",
        selectedText: "text-red-800",
        selectedBorder: "border-red-400",
    },
    NUMERO_KO: {
        label: "NUMERO KO",
        icon: PhoneOff,
        bg: "bg-orange-50",
        text: "text-orange-600",
        border: "border-orange-200",
        dot: "bg-orange-400",
        selectedBg: "bg-orange-100",
        selectedText: "text-orange-800",
        selectedBorder: "border-orange-400",
    },
    INTERESTED: {
        label: "Intéressé",
        icon: ThumbsUp,
        bg: "bg-emerald-50",
        text: "text-emerald-700",
        border: "border-emerald-200",
        dot: "bg-emerald-400",
        selectedBg: "bg-emerald-100",
        selectedText: "text-emerald-800",
        selectedBorder: "border-emerald-500",
    },
    CALLBACK_REQUESTED: {
        label: "Rappel demandé",
        icon: RotateCcw,
        bg: "bg-amber-50",
        text: "text-amber-700",
        border: "border-amber-200",
        dot: "bg-amber-400",
        selectedBg: "bg-amber-100",
        selectedText: "text-amber-800",
        selectedBorder: "border-amber-500",
    },
    MEETING_BOOKED: {
        label: "RDV planifié",
        icon: Calendar,
        bg: "bg-primary-50",
        text: "text-primary-700",
        border: "border-primary-200",
        dot: "bg-primary-400",
        selectedBg: "bg-primary-100",
        selectedText: "text-primary-800",
        selectedBorder: "border-primary-500",
    },
    MEETING_CANCELLED: {
        label: "RDV annulé",
        icon: CalendarX,
        bg: "bg-red-50",
        text: "text-red-600",
        border: "border-red-200",
        dot: "bg-red-400",
        selectedBg: "bg-red-100",
        selectedText: "text-red-800",
        selectedBorder: "border-red-400",
    },
    INVALIDE: {
        label: "Invalide",
        icon: Ban,
        bg: "bg-gray-100",
        text: "text-gray-600",
        border: "border-gray-200",
        dot: "bg-gray-400",
        selectedBg: "bg-gray-200",
        selectedText: "text-gray-800",
        selectedBorder: "border-gray-400",
    },
    DISQUALIFIED: {
        label: "Disqualifié",
        icon: Ban,
        bg: "bg-slate-50",
        text: "text-slate-500",
        border: "border-slate-200",
        dot: "bg-slate-300",
        selectedBg: "bg-slate-100",
        selectedText: "text-slate-700",
        selectedBorder: "border-slate-400",
    },
    ENVOIE_MAIL: {
        label: "Envoi mail",
        icon: Send,
        bg: "bg-blue-50",
        text: "text-blue-700",
        border: "border-blue-200",
        dot: "bg-blue-400",
        selectedBg: "bg-blue-100",
        selectedText: "text-blue-800",
        selectedBorder: "border-blue-500",
    },
};

function formatCustomLabel(key: string): string {
    return key
        .replace(/_/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .split(" ")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
}

// ============================================
// SUB-COMPONENTS
// ============================================

function InfoRow({
    icon: Icon,
    iconColor,
    iconBg,
    label,
    children,
    action,
    editing,
}: {
    icon: React.ElementType;
    iconColor: string;
    iconBg: string;
    label: string;
    children: React.ReactNode;
    action?: React.ReactNode;
    editing?: boolean;
}) {
    return (
        <div
            className={cn(
                "flex items-center gap-3 px-4 py-3 border-b border-slate-100 last:border-0 transition-all duration-150",
                !editing && "hover:bg-slate-50/60 focus-within:bg-slate-50/40"
            )}
            role="group"
            aria-label={label}
        >
            <div
                className={cn(
                    "uad-row-icon w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200",
                    iconBg
                )}
                aria-hidden="true"
            >
                <Icon className={cn("w-3.5 h-3.5", iconColor)} />
            </div>
            <div className="flex-1 min-w-0">
                <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-0.5" id={`field-label-${label.replace(/\s/g, "-").toLowerCase()}`}>
                    {label}
                </p>
                {children}
            </div>
            {action && (
                <div className="shrink-0 flex items-center gap-1">{action}</div>
            )}
        </div>
    );
}

function CopyButton({ text, label }: { text: string; label: string }) {
    const { success } = useToast();
    const [copied, setCopied] = useState(false);
    const handleCopy = () => {
        navigator.clipboard.writeText(text);
        success("Copié", `${label} copié dans le presse-papier`);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    return (
        <button
            onClick={handleCopy}
            aria-label={`Copier ${label}`}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-all duration-150"
        >
            {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
                <Copy className="w-3.5 h-3.5" />
            )}
        </button>
    );
}

function StatusPill({ status }: { status: string }) {
    const cfg = (STATUS_CONFIG as Record<string, (typeof STATUS_CONFIG)["PARTIAL"] | undefined>)[status];
    if (!cfg) return null; // e.g. INCOMPLETE: intentionally not shown
    const Icon = cfg.icon;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border",
                cfg.bg,
                cfg.color,
                cfg.border
            )}
            aria-label={`Statut: ${cfg.label}`}
        >
            <Icon className="w-3 h-3" aria-hidden="true" />
            {cfg.label}
        </span>
    );
}

// ============================================
// MAIN COMPONENT
// ============================================

export function UnifiedActionDrawer({
    isOpen,
    onClose,
    contactId,
    companyId,
    missionId,
    missionName,
    clientBookingUrl,
    clientInterlocuteurs,
    preferredInterlocuteurId,
    preferredInterlocuteurIds,
    initialResult,
    onActionRecorded,
    onProspectAdded,
    onOpenCompany,
    onValidateAndNext,
    onContactSelect,
    onBookingDialogOpenChange,
    onAlloDialogOpenChange,
    telephonyCallId,
    enableGooglePhoneLookup = false,
    enableCompanyAiEnrichment,
    summary,
    docked = false,
    script,

}: UnifiedActionDrawerProps) {
    const { success, error: showError, info: showInfo } = useToast();
    const { data: session } = useSession();
    const isManager = session?.user?.role === "MANAGER";

    const queryClient = useQueryClient();
    const [activeTab, setActiveTab] = useState<"contact" | "company">("contact");

    type ActionItem = {
        id: string;
        result: string;
        note: string | null;
        createdAt: string;
        callbackDate?: string | null;
        channel?: string;
        duration?: number | null;
        callSummary?: string | null;
        meetingType?: string | null;
        meetingAddress?: string | null;
        campaign?: { name: string };
        sdr?: { id: string; name: string };
        contactId?: string | null;
        contact?: {
            firstName: string | null;
            lastName: string | null;
            company?: { id: string; list?: { name: string } | null } | null;
        } | null;
        company?: { id: string; list?: { name: string } | null } | null;
    };

    // React Query: company
    const { data: company = null, isFetching: companyFetching } = useQuery({
        queryKey: sdrUnifiedDrawerCompanyKey(isOpen && companyId ? companyId : null),
        queryFn: async () => {
            const r = await fetch(`/api/companies/${companyId}?light=true`);
            const j = await r.json();
            if (!j.success || !j.data) throw new Error(j.error || "Impossible de charger la société");
            return j.data as Company;
        },
        enabled: isOpen && !!companyId,
        staleTime: 30_000,
    });

    // React Query: contact
    const { data: contact = null, isFetching: contactFetching } = useQuery({
        queryKey: sdrUnifiedDrawerContactKey(isOpen && contactId ? contactId : null),
        queryFn: async () => {
            const r = await fetch(`/api/contacts/${contactId}`);
            const j = await r.json();
            if (!j.success || !j.data) throw new Error(j.error || "Impossible de charger le contact");
            return j.data as Contact;
        },
        enabled: isOpen && !!contactId,
        staleTime: 30_000,
    });

    const loading = companyFetching || contactFetching;

    // Set active tab when contactId changes
    useEffect(() => {
        if (contactId) setActiveTab("contact");
        else setActiveTab("company");
    }, [contactId]);

    // React Query: actions history
    const actionsQueryKey = sdrUnifiedDrawerActionsKey(contactId, companyId);
    // Whole-company history, copies in the mission's other lists included: calls on
    // the company, on another of its contacts or on another list's copy of it are
    // exactly what the SDR must see before dialling.
    const q = companyId ? `companyId=${companyId}&includeTwins=true` : `contactId=${contactId}`;
    const {
        data: actions = [],
        isFetching: actionsLoading,
    } = useQuery<ActionItem[]>({
        queryKey: actionsQueryKey,
        queryFn: async () => {
            const r = await fetch(`/api/actions?${q}&limit=${ACTIONS_HISTORY_LIMIT}`);
            const j = await r.json();
            if (!j.success || !Array.isArray(j.data)) throw new Error("Impossible de charger l'historique des actions");
            return j.data;
        },
        enabled: isOpen && !!(contactId || companyId),
        staleTime: 10_000,
    });

    const refetchActions = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
    }, [queryClient, actionsQueryKey]);

    const companyAdditionalPhones = useMemo(() => {
        const value = company?.customData?.additionalPhones;
        return Array.isArray(value)
            ? value.filter(
                  (phone): phone is string =>
                      typeof phone === "string" && phone.trim().length > 0,
              )
            : [];
    }, [company?.customData]);

    const contactHasPhone = hasUsablePhone(
        contact?.phone,
        contact?.additionalPhones ?? [],
    );
    const companyHasPhone = hasUsablePhone(
        company?.phone,
        companyAdditionalPhones,
    );

    const handleGooglePhoneApplied = useCallback(() => {
        queryClient.invalidateQueries({
            queryKey: sdrUnifiedDrawerCompanyKey(companyId),
        });
    }, [companyId, queryClient]);

    // The AI panel supersedes the phone-only Google block: one place to complete the sheet.
    const showCompanyAiEnrichment = enableCompanyAiEnrichment ?? enableGooglePhoneLookup;

    // React Query: campaigns
    const { data: campaigns = [], isFetching: campaignsLoading } = useQuery<
        Array<{ id: string; name: string; mission?: { channel: string } }>
    >({
        queryKey: sdrUnifiedDrawerCampaignsKey(isOpen && missionId ? missionId : null),
        queryFn: async () => {
            const r = await fetch(`/api/campaigns?missionId=${missionId}&isActive=true&limit=50`);
            const j = await r.json();
            if (!j.success || !Array.isArray(j.data)) return [];
            return j.data;
        },
        enabled: isOpen && !!missionId,
        staleTime: 60_000,
    });

    const isCallCampaign = useMemo(
        () => campaigns[0]?.mission?.channel === "CALL",
        [campaigns]
    );

    // React Query: client booking config (booking URL + interlocuteur calendars).
    // Host pages that already have this data pass it as props; the rest (rappels, historique…)
    // rely on this fallback so the "Ouvrir le calendrier client" button is available everywhere.
    // The same fallback also resolves the list's commercial (preferredInterlocuteurId) when the
    // host page doesn't pass it, so the booking view opens on that calendar everywhere.
    const bookingPropsProvided = clientBookingUrl !== undefined || clientInterlocuteurs !== undefined;
    const needsClientBookingFetch = !bookingPropsProvided || preferredInterlocuteurId === undefined;
    const { data: fetchedClientBooking } = useQuery<{
        bookingUrl: string;
        interlocuteurs: ClientInterlocuteur[];
        preferredInterlocuteurId: string | null;
        preferredInterlocuteurIds: string[];
    }>({
        queryKey: sdrClientBookingKey(
            isOpen && needsClientBookingFetch && missionId ? missionId : null,
            companyId || null
        ),
        queryFn: async () => {
            const qs = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";
            const r = await fetch(`/api/missions/${missionId}/client-booking${qs}`);
            const j = await r.json();
            if (!j.success) return { bookingUrl: "", interlocuteurs: [], preferredInterlocuteurId: null, preferredInterlocuteurIds: [] };
            return {
                bookingUrl: j.data?.bookingUrl ?? "",
                interlocuteurs: Array.isArray(j.data?.interlocuteurs) ? j.data.interlocuteurs : [],
                preferredInterlocuteurId: j.data?.preferredInterlocuteurId ?? null,
                preferredInterlocuteurIds: Array.isArray(j.data?.preferredInterlocuteurIds) ? j.data.preferredInterlocuteurIds : [],
            };
        },
        enabled: isOpen && !!missionId && needsClientBookingFetch,
        staleTime: 120_000,
    });

    const effectiveBookingUrl = clientBookingUrl ?? fetchedClientBooking?.bookingUrl ?? "";
    const effectiveInterlocuteurs = clientInterlocuteurs ?? fetchedClientBooking?.interlocuteurs;
    const effectivePreferredInterlocuteurId =
        preferredInterlocuteurId !== undefined
            ? preferredInterlocuteurId
            : fetchedClientBooking?.preferredInterlocuteurId ?? null;
    const effectivePreferredInterlocuteurIds =
        preferredInterlocuteurId !== undefined
            ? (preferredInterlocuteurIds?.length ? preferredInterlocuteurIds : preferredInterlocuteurId ? [preferredInterlocuteurId] : [])
            : fetchedClientBooking?.preferredInterlocuteurIds ?? [];
    const hasClientCalendar =
        Boolean(effectiveBookingUrl) ||
        Boolean(effectiveInterlocuteurs?.some((i) => (i.bookingLinks?.length ?? 0) > 0));

    // React Query: action status config
    const { data: statusConfig = null } = useQuery<{
        statuses: Array<{
            code: string;
            label: string;
            color?: string | null;
            requiresNote: boolean;
            triggersCallback?: boolean;
            triggersExclusion?: boolean;
            exclusionTarget?: "COMPANY" | "CONTACT" | null;
        }>;
    } | null>({
        queryKey: sdrUnifiedDrawerStatusConfigKey(isOpen && missionId ? missionId : null),
        queryFn: async () => {
            const r = await fetch(`/api/config/action-statuses?missionId=${missionId}`);
            const j = await r.json();
            if (!j.success || !j.data?.statuses) return null;
            return { statuses: j.data.statuses };
        },
        enabled: isOpen && !!missionId,
        staleTime: 120_000,
    });

    // Action form
    const [newActionResult, setNewActionResult] = useState<string>("");
    useEffect(() => {
        if (isOpen && initialResult) setNewActionResult(initialResult);
    }, [isOpen, initialResult, contactId, companyId]);
    const [newActionNote, setNewActionNote] = useState("");
    const [newCallbackDateValue, setNewCallbackDateValue] = useState("");
    const noteRef = useRef<HTMLTextAreaElement>(null);

    // "Ne plus contacter" carried by the same submit as the action itself.
    const [exclusionPanel, setExclusionPanel] = useState<ExclusionPanelState>(EMPTY_EXCLUSION_PANEL);

    // Edit / delete an existing history entry (re-qualify a status in place
    // instead of creating a duplicate action record)
    const [editingActionId, setEditingActionId] = useState<string | null>(null);
    const [editActionResult, setEditActionResult] = useState("");
    const [editActionNote, setEditActionNote] = useState("");
    const [deleteConfirmActionId, setDeleteConfirmActionId] = useState<string | null>(null);

    const [alloDialogOpen, setAlloDialogOpen] = useState(false);
    const [alloDialogCalls, setAlloDialogCalls] = useState<AlloCallItem[]>([]);
    const [alloDialogLoading, setAlloDialogLoading] = useState(false);
    const [alloDialogSelectedId, setAlloDialogSelectedId] = useState<string | null>(null);
    const [alloDialogFilterPhone, setAlloDialogFilterPhone] = useState("");
    const [alloDialogAlloLineCount, setAlloDialogAlloLineCount] = useState<number | null>(null);
    const [linkedAlloCall, setLinkedAlloCall] = useState<AlloCallItem | null>(null);
    const linkedAlloCallRef = useRef<AlloCallItem | null>(null);
    useEffect(() => {
        linkedAlloCallRef.current = linkedAlloCall;
    }, [linkedAlloCall]);

    const [showBookingDrawer, setShowBookingDrawer] = useState(false);
    const [rdvDate, setRdvDate] = useState("");
    const [meetingType, setMeetingType] = useState<"VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | "">("");
    const [meetingCat, setMeetingCat] = useState<"EXPLORATOIRE" | "BESOIN" | "">("");
    const [meetingJoinUrl, setMeetingJoinUrl] = useState("");
    const [meetingAddress, setMeetingAddress] = useState("");
    const [meetingPhone, setMeetingPhone] = useState("");
    useEffect(() => {
        onBookingDialogOpenChange?.(showBookingDrawer);
    }, [showBookingDrawer, onBookingDialogOpenChange]);

    useEffect(() => {
        if (!isOpen) onBookingDialogOpenChange?.(false);
    }, [isOpen, onBookingDialogOpenChange]);

    useEffect(() => {
        onAlloDialogOpenChange?.(alloDialogOpen);
    }, [alloDialogOpen, onAlloDialogOpenChange]);

    useEffect(() => {
        if (!isOpen) onAlloDialogOpenChange?.(false);
    }, [isOpen, onAlloDialogOpenChange]);

    const [showAddContact, setShowAddContact] = useState(false);
    const [showNewProspect, setShowNewProspect] = useState(false);

    // Can SDRs add companies on this mission (per-mission setting), and was this
    // company itself added by an SDR? See lib/prospect-submissions.
    const { data: prospectContext = null } = useQuery<
        (ProspectSubmissionContext & { origin: ProspectOrigin | null }) | null
    >({
        queryKey: ["prospect-submission-context", companyId, contactId],
        queryFn: async () => {
            const params = new URLSearchParams({ companyId });
            if (contactId) params.set("contactId", contactId);
            const r = await fetch(`/api/sdr/prospect-submissions/context?${params}`);
            const j = await r.json();
            return j.success ? j.data : null;
        },
        enabled: isOpen && !!companyId,
        staleTime: 60_000,
    });
    const canAddProspect = !!prospectContext && prospectContext.mode !== "OFF" && (prospectContext.lists?.length ?? 0) > 0;
    const prospectOrigin = prospectContext?.origin ?? null;

    const [expandedNotes, setExpandedNotes] = useState<Set<string>>(new Set());
    const notesDefaultInitializedForKeyRef = useRef<string | null>(null);
    const [historyExpanded, setHistoryExpanded] = useState(true);
    const [expandedCompanyContactId, setExpandedCompanyContactId] = useState<string | null>(null);
    const [newInterlocutorContact, setNewInterlocutorContact] = useState({
        firstName: "",
        lastName: "",
        phone: "",
        email: "",
    });
    const [interlocutorContactSaved, setInterlocutorContactSaved] = useState(false);

    // Inline editing
    const [isEditingContact, setIsEditingContact] = useState(false);
    const [isEditingCompany, setIsEditingCompany] = useState(false);
    const [editContactData, setEditContactData] = useState<Partial<Contact>>({});
    const [editCompanyData, setEditCompanyData] = useState<Partial<Company>>({});

    // ── Inline email panel (ENVOIE_MAIL) ──────────────────────────────────────
    const [emailSelectedMailboxId, setEmailSelectedMailboxId] = useState<string>("");
    const [emailSelectedTemplateId, setEmailSelectedTemplateId] = useState<string>("");
    const [emailPreviewTemplateId, setEmailPreviewTemplateId] = useState<string>("");

    // Auto-focus note textarea when result requiring note is selected
    useEffect(() => {
        if (newActionResult && getRequiresNote(newActionResult)) {
            setTimeout(() => noteRef.current?.focus(), 50);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newActionResult]);

    useEffect(() => {
        if (newActionResult !== "MAUVAIS_INTERLOCUTEUR") {
            setNewInterlocutorContact({ firstName: "", lastName: "", phone: "", email: "" });
            setInterlocutorContactSaved(false);
        }
    }, [newActionResult]);

    const toggleNoteExpand = (actionId: string) => {
        setExpandedNotes((prev) => {
            const next = new Set(prev);
            if (next.has(actionId)) next.delete(actionId);
            else next.add(actionId);
            return next;
        });
    };

    useEffect(() => {
        if (!isOpen) {
            notesDefaultInitializedForKeyRef.current = null;
            setExpandedNotes(new Set());
            return;
        }

        const historyTargetKey = `${companyId ?? ""}:${contactId ?? ""}`;
        if (notesDefaultInitializedForKeyRef.current === historyTargetKey) return;
        if (actionsLoading) return;

        const noteActionIds = actions
            .filter((action) => Boolean(action.note?.trim()))
            .map((action) => action.id);
        setExpandedNotes(new Set(noteActionIds));
        notesDefaultInitializedForKeyRef.current = historyTargetKey;
    }, [isOpen, companyId, contactId, actionsLoading, actions]);

    // Reset editing when drawer closes
    useEffect(() => {
        if (!isOpen || !companyId) {
            setIsEditingContact(false);
            setIsEditingCompany(false);
            setExpandedCompanyContactId(null);
        }
    }, [isOpen, companyId]);

    useEffect(() => {
        if (!isOpen) {
            setLinkedAlloCall(null);
            setAlloDialogOpen(false);
            setAlloDialogCalls([]);
            setAlloDialogSelectedId(null);
            setAlloDialogFilterPhone("");
            setAlloDialogAlloLineCount(null);
        }
    }, [isOpen]);

    useEffect(() => {
        if (isOpen && (company || contact)) {
            trackLeadView({
                leadId: contactId || companyId,
                companyName: company?.name,
                contactName: contact ? `${contact.firstName || ""} ${contact.lastName || ""}`.trim() : undefined,
                status: contact?.status || company?.status,
                missionId: missionId,
                campaignId: campaigns[0]?.id,
            });
        }
    }, [isOpen, contactId, companyId, company?.name, contact?.firstName, contact?.lastName, missionId, campaigns]);

    const openAlloDialog = useCallback(async () => {
        const phone =
            contact?.phone || (isCallCampaign && company?.phone ? company.phone : null);
        if (!phone) {
            showError("Numéro manquant", "Aucun numéro de téléphone trouvé pour ce contact.");
            return;
        }
        setAlloDialogFilterPhone(phone);
        setAlloDialogAlloLineCount(null);
        setAlloDialogOpen(true);
        setAlloDialogLoading(true);
        setAlloDialogCalls([]);
        setAlloDialogSelectedId(null);
        try {
            const res = await fetch(`/api/sdr/calls/for-contact?phone=${encodeURIComponent(phone)}`);
            const json = await res.json();
            if (json.success) {
                setAlloDialogCalls(json.data.calls ?? []);
                const meta = json.data?.meta as { filterPhone?: string; alloLineCount?: number } | undefined;
                if (meta?.filterPhone) setAlloDialogFilterPhone(meta.filterPhone);
                if (typeof meta?.alloLineCount === "number") setAlloDialogAlloLineCount(meta.alloLineCount);
            } else {
                showError("Erreur Allo", json.error ?? "Impossible de charger les appels.");
                setAlloDialogOpen(false);
            }
        } catch {
            showError("Erreur réseau", "Impossible de contacter Allo.");
            setAlloDialogOpen(false);
        } finally {
            setAlloDialogLoading(false);
        }
    }, [contact, company, isCallCampaign, showError]);

    const confirmAlloCall = useCallback(() => {
        const call = alloDialogCalls.find((c) => c.id === alloDialogSelectedId);
        if (!call) return;
        setLinkedAlloCall(call);
        setAlloDialogOpen(false);
    }, [alloDialogCalls, alloDialogSelectedId]);

    // "Pas bon contact" — one-click BAD_CONTACT action
    const handleBadContact = async (targetContactId?: string) => {
        const campaignId = campaigns[0]?.id;
        if (!campaignId) return;
        try {
            const channel = (campaigns[0]?.mission?.channel ?? "CALL") as "CALL" | "EMAIL" | "LINKEDIN";
            const res = await fetch("/api/actions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contactId: targetContactId || contactId || undefined,
                    companyId: (targetContactId || contactId) ? undefined : companyId,
                    ...(telephonyCallId ? { telephonyCallId } : {}),
                    campaignId,
                    channel,
                    result: "BAD_CONTACT",
                    note: "Mauvais contact",
                }),
            });
            const json = await res.json();
            if (json.success) {
                success("Contact marqué", "Ce contact a été marqué comme mauvais contact");
                queryClient.invalidateQueries({ queryKey: actionsQueryKey });
                onActionRecorded?.();
                if (!targetContactId || targetContactId === contactId) {
                    onValidateAndNext?.();
                }
            } else {
                showError("Erreur", json.error || "Impossible d'enregistrer");
            }
        } catch {
            showError("Erreur", "Erreur de connexion");
        }
    };

    // ── Email mailboxes (React Query) ──
    type Mailbox = { id: string; email: string; displayName: string | null; isMissionDefault?: boolean };
    const isEmailMode = newActionResult === "ENVOIE_MAIL";
    const { data: emailMailboxes = [], isFetching: emailMailboxesLoading } = useQuery<Mailbox[]>({
        queryKey: sdrUnifiedDrawerMailboxesKey(isOpen && isEmailMode && missionId ? missionId : null),
        queryFn: async () => {
            // Mailboxes the user may send from; the mission default comes first
            // (an assigned SDR may use it without owning it).
            const qs = missionId ? `&missionId=${encodeURIComponent(missionId)}` : "";
            const res = await fetch(`/api/email/mailboxes?scope=sendable${qs}`);
            const json = await res.json();
            return json.success && Array.isArray(json.data) ? (json.data as Mailbox[]) : [];
        },
        enabled: isOpen && isEmailMode,
        staleTime: 60_000,
    });

    // Auto-select preferred mailbox when list loads
    useEffect(() => {
        if (emailMailboxes.length > 0 && !emailSelectedMailboxId) {
            setEmailSelectedMailboxId((emailMailboxes.find((m) => m.isMissionDefault) ?? emailMailboxes[0]).id);
        }
    }, [emailMailboxes, emailSelectedMailboxId]);

    // ── Email templates (React Query) ──
    type MissionTemplate = { id: string; templateId: string; order: number; template: { id: string; name: string; subject: string; bodyHtml: string; category: string } };
    const { data: emailTemplates = [], isFetching: emailTemplatesLoading } = useQuery<MissionTemplate[]>({
        queryKey: sdrUnifiedDrawerTemplatesKey(isOpen && isEmailMode && missionId ? missionId : null),
        queryFn: async () => {
            const tr = await fetch(`/api/missions/${missionId}/templates`);
            const tj = await tr.json();
            return tj.success ? (tj.data || []) : [];
        },
        enabled: isOpen && isEmailMode && !!missionId,
        staleTime: 60_000,
    });

    // Auto-select first template when list loads
    useEffect(() => {
        if (emailTemplates.length > 0 && !emailSelectedTemplateId) {
            setEmailSelectedTemplateId(emailTemplates[0].templateId);
        }
    }, [emailTemplates, emailSelectedTemplateId]);

    // Reset email panel state when result changes away from ENVOIE_MAIL
    useEffect(() => {
        if (!isEmailMode) {
            setEmailSelectedTemplateId("");
            setEmailPreviewTemplateId("");
        }
    }, [isEmailMode]);

    // ── Derived state ──────────────────────────────────────────────────────────

    const getRequiresNote = useCallback(
        (code: string) =>
            statusConfig?.statuses?.find((s) => s.code === code)?.requiresNote ??
            ["INTERESTED", "CALLBACK_REQUESTED", "ENVOIE_MAIL"].includes(code),
        [statusConfig]
    );

    const statusOptions = useMemo(
        () => {
            const raw =
                statusConfig?.statuses?.length
                    ? statusConfig.statuses.map((s) => ({ value: s.code, label: s.label, title: getStatusHoverHint(s.code, s.label) }))
                    : Object.entries(ACTION_RESULT_LABELS).map(([value, label]) => ({ value, label, title: getStatusHoverHint(value, label) }));
            // Exclude MEETING_CANCELLED from call result options — invalid phone / bad number
            // should use NUMERO_KO, BAD_CONTACT, or INVALIDE, not meeting cancelled
            return raw.filter((opt) => opt.value !== "MEETING_CANCELLED");
        },
        [statusConfig]
    );

    const statusLabels = useMemo<Record<string, string>>(
        () =>
            statusConfig?.statuses?.length
                ? {
                    // History rows carry the stored enum (a custom "A_RAPPELER" is saved as
                    // CALLBACK_REQUESTED): label them with the mission's wording too.
                    ...ACTION_RESULT_LABELS,
                    ...Object.fromEntries(statusConfig.statuses.flatMap((s) => {
                        const stored = resolveCallbackEnum(s.code, s.label);
                        return stored && stored !== s.code ? [[stored, s.label]] : [];
                    })),
                    ...Object.fromEntries(statusConfig.statuses.map((s) => [s.code, s.label])),
                }
                : { ...ACTION_RESULT_LABELS },
        [statusConfig]
    );

    const callbackResultCodes = useMemo(() => {
        // Same rule as the server (lib/callbacks/codes.ts): flagged triggersCallback,
        // or a default callback code. No name guessing ("NE PAS RAPPELER" is not one).
        return callbackCodesForUi(statusConfig?.statuses ?? []);
    }, [statusConfig]);

    const isCallbackResult = useCallback(
        (code: string | null | undefined) => !!code && callbackResultCodes.has(code),
        [callbackResultCodes]
    );

    const renderStatusWithHint = useCallback((resultCode: string) => {
        const label = statusLabels[resultCode] ?? resultCode;
        const hint = getStatusHoverHint(resultCode, label);
        if (!hint) return <span>{label}</span>;
        return (
            <Tooltip
                position="top"
                maxWidth="max-w-sm"
                content={
                    <div className="space-y-1">
                        {hint.split("\n").map((line, idx) => (
                            <p key={`${resultCode}-${idx}`} className="text-xs leading-relaxed">
                                {line}
                            </p>
                        ))}
                    </div>
                }
            >
                <span className="underline decoration-dotted underline-offset-2 cursor-help">{label}</span>
            </Tooltip>
        );
    }, [statusLabels]);

    const { dial: softphoneDial, call: softphoneCall, hangup: softphoneHangup, enabled: softphoneEnabled } = useSoftphone();

    // Docked pane tabs. A new prospect opens on « Appel »; a call to this
    // prospect brings up the script while talking, and the result once it ends.
    const [paneTab, setPaneTab] = useState<"appel" | "script" | "sms">("appel");
    const paneProspectKey = `${contactId ?? ""}|${companyId}`;
    const [paneProspect, setPaneProspect] = useState(paneProspectKey);
    const callHere: "none" | "live" | "ended" =
        softphoneCall && softphoneCall.target.companyId === companyId ? (isCallActive(softphoneCall) ? "live" : "ended") : "none";
    const [seenCallHere, setSeenCallHere] = useState(callHere);
    if (paneProspect !== paneProspectKey) {
        setPaneProspect(paneProspectKey);
        setPaneTab("appel");
    }
    if (seenCallHere !== callHere) {
        setSeenCallHere(callHere);
        if (callHere === "live" && script) setPaneTab("script");
        else if (callHere === "ended") setPaneTab("appel");
    }
    /** Shown in the current tab (always true for the classic drawer). */
    const inPane = (tab: "appel" | "script" | "sms") => !docked || paneTab === tab;
    // Every number of the fiche — the contact's, their colleagues', the company's — labelled
    // with whose line it is and ordered mobile-first (lib/sdr-queue/phone-labels.ts).
    const labelledPhones = useMemo(
        () =>
            labelPhones({
                contact: contact
                    ? { id: contact.id, firstName: contact.firstName, lastName: contact.lastName, phone: contact.phone, additionalPhones: contact.additionalPhones }
                    : null,
                company: company ? { phone: company.phone, additionalPhones: companyAdditionalPhones } : null,
                siblings: (company?.contacts ?? []).filter((c) => c.id !== contact?.id),
            }),
        [contact, company, companyAdditionalPhones],
    );
    const primaryPhone = useMemo(() => {
        if (contact?.phone) return { number: contact.phone, label: "Contact" };
        // No main number on the contact: their own other number comes before the switchboard.
        const ownOther = labelledPhones.find((p) => p.owner === "contact");
        if (ownOther) return { number: ownOther.number, label: "Contact" };
        if (company?.phone) return { number: company.phone, label: "Société" };
        return null;
    }, [contact, company, labelledPhones]);
    const primaryLabelled = primaryPhone ? labelledPhones.find((p) => p.key === phoneKeyOf(primaryPhone.number)) : undefined;

    const primaryEmail = useMemo(() => {
        if (contact?.email) return contact.email;
        return company?.contacts?.find((c) => c.email)?.email ?? null;
    }, [contact, company]);

    const displayName = useMemo(() => {
        if (contact) {
            const n = `${contact.firstName || ""} ${contact.lastName || ""}`.trim();
            return n || company?.name || "Sans nom";
        }
        return company?.name || "Sans nom";
    }, [contact, company]);

    const hasPriorCall = useMemo(
        () => actions.some((a) => a.channel === "CALL"),
        [actions]
    );

    /** Where an entry was logged, when it isn't on this contact itself. */
    const getHistoryOrigin = (a: ActionItem): string | null => {
        const entryCompany = a.company ?? a.contact?.company ?? null;
        if (entryCompany && entryCompany.id !== companyId) {
            return entryCompany.list?.name ? `Autre liste · ${entryCompany.list.name}` : "Autre liste";
        }
        if (!contactId) return null;
        if (!a.contactId) return "Sur la société";
        if (a.contactId !== contactId) {
            const name = `${a.contact?.firstName ?? ""} ${a.contact?.lastName ?? ""}`.trim();
            return name ? `Sur ${name}` : "Autre contact";
        }
        return null;
    };

    const priorCallActions = useMemo(
        () =>
            actions
                .filter((a) => a.channel === "CALL")
                .sort(
                    (a, b) =>
                        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                )
                .slice(0, 3),
        [actions]
    );

    const noteRequiredForResult = newActionResult ? getRequiresNote(newActionResult) : false;
    const isRefusalResult = newActionResult === "REFUS";
    const isOutOfTargetResult = newActionResult === "HORS_CIBLE";

    // Either endpoint may carry it: a contact inherits its company's rule.
    const activeExclusion = useMemo(() => {
        const raw =
            (contact as { exclusion?: ExclusionDetail | null } | null)?.exclusion ??
            (company as { exclusion?: ExclusionDetail | null } | null)?.exclusion ??
            null;
        return raw ?? null;
    }, [contact, company]);

    // Direct "ne plus contacter" from the drawer (company or contact), independent of
    // logging an action. CLIENT scope: the server derives the client from the prospect.
    const [excludeDialogOpen, setExcludeDialogOpen] = useState(false);
    const excludeMutation = useMutation({
        mutationFn: async (payload: ExcludePayload) => {
            const res = await fetch("/api/exclusions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    target: payload.target,
                    scope: payload.scope,
                    scopeId: payload.scope === "MISSION" ? missionId ?? null : null,
                    companyId: companyId || null,
                    contactId: payload.target === "CONTACT" ? contactId || null : null,
                    reason: payload.reason,
                    duration: payload.duration,
                }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Exclusion impossible");
            return json.data as { label?: string; appliedContacts?: number; appliedCompanies?: number };
        },
        onSuccess: (rule) => {
            success(
                "Blacklist",
                `${rule?.label ?? "Exclusion enregistrée"} — retiré de la file d'appel.`
            );
            setExcludeDialogOpen(false);
            if (companyId) queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
            if (contactId) queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
            onActionRecorded?.();
        },
        onError: (err: Error) => showError("Exclusion non enregistrée", err.message),
    });

    const selectedStatusDef = useMemo(
        () => statusConfig?.statuses?.find((s) => s.code === newActionResult) ?? null,
        [statusConfig, newActionResult]
    );
    const statusIsFinal = !!selectedStatusDef?.triggersExclusion;

    // Pre-arm on a status that genuinely means "dead end", and stand down on any
    // other. Without the reset, picking "Refus catégorique" then switching to
    // "Rappel" would silently keep the exclusion armed.
    useEffect(() => {
        if (statusIsFinal) {
            setExclusionPanel((prev) => ({
                armed: true,
                target: selectedStatusDef?.exclusionTarget ?? (contactId ? "CONTACT" : "COMPANY"),
                reason: prev.reason,
                duration: prev.duration,
            }));
        } else {
            setExclusionPanel(EMPTY_EXCLUSION_PANEL);
        }
    }, [statusIsFinal, selectedStatusDef?.exclusionTarget, contactId]);
    const textFieldRequiredForResult = noteRequiredForResult || isRefusalResult || isOutOfTargetResult;
    const notePlaceholder = useMemo(() => {
        switch (newActionResult) {
            case "INTERESTED": return "Qu'est-ce qui a suscité l'intérêt ? Prochaine étape ?";
            case "CALLBACK_REQUESTED": return "À quel sujet rappeler ? Date souhaitée ?";
            case "REFUS": return "Raison du refus (texte libre)...";
            case "HORS_CIBLE": return "Raison du hors cible (texte libre)...";
            case "DISQUALIFIED": return "Pourquoi ce contact est-il disqualifié ?";
            case "MEETING_BOOKED": return "Détails du rendez-vous planifié...";
            case "ENVOIE_MAIL": return "Objet et résumé de l'email envoyé...";
            default: return textFieldRequiredForResult ? "Note requise pour ce résultat : ce qu'il faut retenir…" : "Ajouter une note optionnelle...";
        }
    }, [newActionResult, textFieldRequiredForResult]);

    // ── Actions ────────────────────────────────────────────────────────────────

    const summarizeNoteMutation = useMutation({
        mutationFn: async (payload: { text?: string; linkedCall?: AlloCallItem | null }) => {
            const transcription =
                payload.linkedCall?.transcription ??
                (payload.linkedCall?.transcript?.length ?
                    payload.linkedCall.transcript.map((t) => `${t.source}: ${t.text}`).join("\n")
                :   undefined);

            const res = await fetch("/api/ai/mistral/note-improve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    text: payload.text || undefined,
                    channel: newActionResult === "ENVOIE_MAIL" ? "EMAIL" : (campaigns[0]?.mission?.channel ?? "CALL"),
                    resultCode: newActionResult || undefined,
                    resultLabel: newActionResult ? (statusLabels[newActionResult] ?? newActionResult) : undefined,
                    callSummary: payload.linkedCall?.summary ?? undefined,
                    transcription,
                }),
            });
            const json = await res.json();
            if (!json.success || !json.data?.improvedText) {
                throw new Error(json.error || "Impossible de générer le résumé avec l'IA");
            }
            return json.data.improvedText as string;
        },
        onSuccess: (summaryText) => setNewActionNote(summaryText),
        onError: (err: Error) => showError("Erreur IA", err.message || "Connexion à l'IA impossible"),
    });

    const handleSummarizeWithAi = () => {
        const trimmed = newActionNote.trim();
        const hasCallData = Boolean(
            linkedAlloCall?.summary?.trim() || linkedAlloCall?.transcript?.length || linkedAlloCall?.transcription?.trim()
        );

        if (!trimmed && !hasCallData) {
            showError(
                "Données insuffisantes",
                "Saisissez des notes ou associez un appel Allo pour que l'IA puisse générer un résumé."
            );
            return;
        }

        if (trimmed && trimmed.length < MIN_NOTE_LENGTH_FOR_AI_RESUME && !hasCallData) {
            showError(
                "Texte trop court",
                `Saisissez au moins ${MIN_NOTE_LENGTH_FOR_AI_RESUME} caractères ou associez un appel Allo.`
            );
            return;
        }

        summarizeNoteMutation.mutate({
            text: trimmed,
            linkedCall: linkedAlloCall,
        });
    };

    // ── Send email from inline panel + record action ────────────────────────
    const getChosenTemplateId = () => {
        // Prefer explicit selection; otherwise fall back to first template if any
        if (emailSelectedTemplateId) return emailSelectedTemplateId;
        if (emailTemplates.length > 0) return emailTemplates[0].templateId;
        return null;
    };

    const sendEmailMutation = useMutation({
        mutationFn: async ({ andNext }: { andNext?: boolean }) => {
            const recipientEmail = contact?.email;
            if (!recipientEmail) throw new Error("Ce contact n'a pas d'adresse email");
            if (!emailSelectedMailboxId) throw new Error("Sélectionnez une boîte d'envoi");
            const chosenTemplateId = getChosenTemplateId();
            if (!chosenTemplateId) throw new Error("Sélectionnez un template d'email");

            const sendRes = await fetch("/api/email/quick-send", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mailboxId: emailSelectedMailboxId,
                    templateId: chosenTemplateId,
                    to: [{ email: recipientEmail }],
                    contactId: contactId || undefined,
                    companyId: contactId ? undefined : companyId,
                    missionId: missionId || undefined,
                }),
            });
            const sendJson = await sendRes.json();
            if (!sendJson.success) throw new Error(sendJson.error || "Impossible d'envoyer l'email");

            const campaignId = campaigns[0]?.id;
            if (campaignId) {
                const template = emailTemplates.find(t => t.templateId === chosenTemplateId)?.template;
                await fetch("/api/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contactId: contactId || undefined,
                        companyId: contactId ? undefined : companyId,
                        campaignId,
                        channel: "EMAIL",
                        result: "MAIL_ENVOYE",
                        note: template ? `Email envoyé : ${template.subject}` : "Email envoyé",
                    }),
                });
            }
            return { recipientEmail, andNext };
        },
        onSuccess: ({ recipientEmail, andNext }) => {
            trackEmailSent({
                leadId: contactId || companyId,
                recipientEmail: recipientEmail || undefined,
                templateId: emailSelectedTemplateId || undefined,
            });
            success("Email envoyé", `Email envoyé avec succès à ${recipientEmail}`);
            setNewActionResult("");
            setEmailSelectedTemplateId("");
            setEmailPreviewTemplateId("");
            onActionRecorded?.();
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            if (andNext && onValidateAndNext) onValidateAndNext();
        },
        onError: (err: Error) => showError("Erreur", err.message || "Erreur lors de l'envoi de l'email"),
    });

    const handleSendEmailAndRecord = (andNext?: boolean) => sendEmailMutation.mutate({ andNext });

    /**
     * The Allo call the SDR picked by hand («  Lier un appel Allo ») goes onto the action
     * it qualifies — a plain action or an RDV booked through the calendar drawer.
     */
    const attachPickedAlloCall = async (actionId: string) => {
        const callToLink = linkedAlloCallRef.current;
        if (!callToLink) return;
        const transcription =
            callToLink.transcription ??
            (callToLink.transcript?.length ?
                callToLink.transcript.map((t) => `${t.source}: ${t.text}`).join("\n")
            :   null);
        try {
            const enrichRes = await fetch(`/api/actions/${actionId}/enrich-call`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    callId: callToLink.id,
                    summary: callToLink.summary ?? null,
                    transcription,
                    recordingUrl: callToLink.recording_url ?? null,
                }),
            });
            const enrichJson = await enrichRes.json();
            if (!enrichJson.success) {
                showError(
                    "Appel non enregistré",
                    enrichJson.error ?? "Les données Allo n'ont pas pu être attachées à l'action."
                );
            }
        } catch {
            showError("Appel non enregistré", "Erreur réseau lors de l'enrichissement.");
        }
    };

    const addActionMutation = useMutation({
        mutationFn: async ({ andNext }: { andNext?: boolean }) => {
            const campaignId = campaigns[0]?.id;
            if (!campaignId) throw new Error("Aucune campagne disponible pour cette mission");
            if (!newActionResult) throw new Error("Sélectionnez un résultat");
            if (requiresSavedInterlocutorBeforeSubmit) {
                throw new Error("Veuillez d'abord sauvegarder le nouveau contact avant d'enregistrer l'action");
            }
            if (textFieldRequiredForResult && !newActionNote.trim()) {
                noteRef.current?.focus();
                throw new Error(
                    isRefusalResult
                        ? "La raison du refus est requise"
                        : isOutOfTargetResult
                            ? "La raison du hors cible est requise"
                            : "Une note est requise pour ce résultat"
                );
            }
            const selectedCampaign = campaigns[0];
            const channel = (selectedCampaign?.mission?.channel ?? "CALL") as "CALL" | "EMAIL" | "LINKEDIN";
            const res = await fetch("/api/actions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contactId: contactId || undefined,
                    companyId: contactId ? undefined : companyId,
                    campaignId,
                    ...(telephonyCallId && newActionResult !== "ENVOIE_MAIL" ? { telephonyCallId } : {}),
                    channel: newActionResult === "ENVOIE_MAIL" ? "EMAIL" : channel,
                    result: newActionResult,
                    note: newActionNote.trim() || undefined,
                    callbackDate:
                        isCallbackResult(newActionResult) && newCallbackDateValue
                            ? new Date(newCallbackDateValue).toISOString()
                            : newActionResult === "MEETING_BOOKED" && rdvDate
                                ? new Date(rdvDate).toISOString()
                                : undefined,
                    ...(newActionResult === "MEETING_BOOKED" && {
                        meetingType: meetingType || undefined,
                        meetingCategory: meetingCat || undefined,
                        meetingAddress: meetingAddress?.trim() || undefined,
                        meetingJoinUrl: meetingJoinUrl?.trim() || undefined,
                        meetingPhone: meetingPhone?.trim() || undefined,
                    }),
                    ...(exclusionPanel.armed && exclusionPanel.reason.trim().length >= 3
                        ? {
                              exclusion: {
                                  target: exclusionPanel.target,
                                  // An SDR excludes for the client they are working
                                  // for; the scope id is resolved server-side.
                                  scope: "CLIENT" as const,
                                  reason: exclusionPanel.reason.trim(),
                                  duration: exclusionPanel.duration,
                              },
                          }
                        : {}),
                }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Impossible d'enregistrer l'action");

            // The action is stored even if the exclusion failed — say so rather
            // than letting the SDR believe the prospect is off the list.
            if (json.data?.exclusionError) {
                showError("Exclusion non enregistrée", json.data.exclusionError);
            } else if (json.data?.exclusion) {
                success(
                    "Retiré de la prospection",
                    `${json.data.exclusion.label} — ${json.data.exclusion.appliedContacts} contact(s) concerné(s).`
                );
            }

            const newActionId = json.data?.id as string | undefined;
            // An absent RDV booked again is the first RDV moved in place: its call
            // recording stays the first call's, so nothing is attached over it.
            const rebookedAbsent = Boolean(json.data?.rebookedAbsent);
            const missionChannel = (selectedCampaign?.mission?.channel ?? "CALL") as string;
            if (newActionId && !rebookedAbsent && missionChannel === "CALL") {
                await attachPickedAlloCall(newActionId);
            }

            return { andNext, rebookedAbsent };
        },
        onSuccess: ({ andNext, rebookedAbsent }) => {
            trackActionLogged({
                leadId: contactId || companyId,
                channel: newActionResult === "ENVOIE_MAIL" ? "EMAIL" : (campaigns[0]?.mission?.channel ?? "CALL"),
                result: newActionResult,
                companyName: company?.name,
                hasCallbackDate: Boolean(newCallbackDateValue || rdvDate),
                callbackDate: newCallbackDateValue || rdvDate || undefined,
                isMeetingBooked: newActionResult === "MEETING_BOOKED",
            });
            if (rebookedAbsent) {
                success("RDV replanifié", "L'absence est levée : le RDV repasse « À venir »");
            } else {
                success("Action enregistrée", "L'action a été ajoutée à l'historique");
            }
            setNewActionNote("");
            setExclusionPanel(EMPTY_EXCLUSION_PANEL);
            setNewActionResult("");
            setNewCallbackDateValue("");
            setLinkedAlloCall(null);
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            if (rebookedAbsent) queryClient.invalidateQueries({ queryKey: ABSENT_RDV_ALERT_QUERY_KEY });
            onActionRecorded?.();
            if (andNext && onValidateAndNext) onValidateAndNext();
        },
        onError: (err: Error) => {
            openReplayTracker.trackError(err, { context: "add_action", leadId: contactId || companyId });
            showError("Erreur", err.message);
        },
    });

    // The booking drawer opens for every RDV. With a client calendar the SDR books the
    // slot in it (that is where the commercial is picked); without one they enter the
    // date, type and place by hand. Saving "RDV pris" with only a note would create a
    // meeting with no date.
    const canOpenBooking = Boolean((contactId && contact) || (companyId && company));
    const handleAddAction = (andNext?: boolean) => {
        if (newActionResult === "MEETING_BOOKED" && canOpenBooking) {
            setShowBookingDrawer(true);
            showInfo(
                hasClientCalendar ? "Choisissez le créneau" : "Renseignez le RDV",
                hasClientCalendar
                    ? "Le RDV est enregistré une fois le créneau réservé dans le calendrier."
                    : "Pas de calendrier client : indiquez la date et le type du RDV, puis confirmez.",
            );
            return;
        }
        addActionMutation.mutate({ andNext });
    };

    // ── Edit / delete an existing action (fix status without duplicating) ───────

    const startEditAction = useCallback((a: ActionItem) => {
        setEditingActionId(a.id);
        setEditActionResult(a.result);
        setEditActionNote(a.note ?? "");
    }, []);

    const cancelEditAction = useCallback(() => {
        setEditingActionId(null);
        setEditActionResult("");
        setEditActionNote("");
    }, []);

    const updateActionMutation = useMutation({
        mutationFn: async ({ actionId, result, note }: { actionId: string; result: string; note: string }) => {
            const res = await fetch(`/api/actions/${actionId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ result, note: note.trim() || undefined }),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Impossible de modifier cette action");
            return json.data;
        },
        onSuccess: () => {
            success("Action mise à jour", "Le statut a été modifié sans créer de doublon");
            cancelEditAction();
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            onActionRecorded?.();
        },
        onError: (err: Error) => showError("Erreur", err.message),
    });

    const handleSaveEditAction = () => {
        if (!editingActionId || !editActionResult) return;
        updateActionMutation.mutate({ actionId: editingActionId, result: editActionResult, note: editActionNote });
    };

    const deleteActionMutation = useMutation({
        mutationFn: async (actionId: string) => {
            const res = await fetch(`/api/actions/${actionId}`, { method: "DELETE" });
            if (res.status !== 204) {
                const json = await res.json().catch(() => null);
                throw new Error(json?.error || "Impossible de supprimer cette action");
            }
        },
        onSuccess: () => {
            success("Action supprimée", "L'entrée a été retirée de l'historique");
            setDeleteConfirmActionId(null);
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            onActionRecorded?.();
        },
        onError: (err: Error) => showError("Erreur", err.message),
    });

    const createInterlocutorContactMutation = useMutation({
        mutationFn: async () => {
            const targetCompanyId = contact?.companyId || company?.id || companyId;
            if (!targetCompanyId) throw new Error("Aucune société liée au contact courant");
            const payload = {
                companyId: targetCompanyId,
                firstName: newInterlocutorContact.firstName.trim() || undefined,
                lastName: newInterlocutorContact.lastName.trim() || undefined,
                phone: newInterlocutorContact.phone.trim() || undefined,
                email: newInterlocutorContact.email.trim() || undefined,
            };
            const isReplacingCurrentContact = !!contactId;
            const res = await fetch(
                isReplacingCurrentContact ? `/api/contacts/${contactId}` : "/api/contacts",
                {
                    method: isReplacingCurrentContact ? "PUT" : "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(
                        isReplacingCurrentContact
                            ? {
                                firstName: payload.firstName ?? null,
                                lastName: payload.lastName ?? null,
                                phone: payload.phone ?? null,
                                email: payload.email ?? null,
                            }
                            : payload
                    ),
                }
            );
            const json = await res.json();
            if (!json.success || !json.data?.id) {
                throw new Error(json.error || "Impossible de sauvegarder le contact");
            }
            return json.data as Contact;
        },
        onSuccess: (createdContact) => {
            success("Contact sauvegardé", "Le bon interlocuteur a été enregistré avec succès");
            setNewInterlocutorContact({ firstName: "", lastName: "", phone: "", email: "" });
            setInterlocutorContactSaved(true);
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(createdContact.companyId) });
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(createdContact.id) });
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            onContactSelect?.(createdContact.id);
        },
        onError: (err: Error) => showError("Erreur", err.message || "Impossible de créer le contact"),
    });

    const hasInterlocutorName =
        newInterlocutorContact.firstName.trim().length > 0 ||
        newInterlocutorContact.lastName.trim().length > 0;
    const hasInterlocutorChannel =
        newInterlocutorContact.phone.trim().length > 0 ||
        newInterlocutorContact.email.trim().length > 0;
    const canCreateInterlocutorContact =
        !!(contact?.companyId || company?.id || companyId) &&
        hasInterlocutorName &&
        hasInterlocutorChannel &&
        !createInterlocutorContactMutation.isPending;
    const hasStartedInterlocutorInput =
        newInterlocutorContact.firstName.trim().length > 0 ||
        newInterlocutorContact.lastName.trim().length > 0 ||
        newInterlocutorContact.phone.trim().length > 0 ||
        newInterlocutorContact.email.trim().length > 0;
    const requiresSavedInterlocutorBeforeSubmit =
        newActionResult === "MAUVAIS_INTERLOCUTEUR" &&
        (hasStartedInterlocutorInput || interlocutorContactSaved) &&
        !interlocutorContactSaved;

    const saveContactMutation = useMutation({
        mutationFn: async () => {
            if (!contactId) throw new Error("Aucun contact sélectionné");
            const payload = {
                ...editContactData,
                additionalPhones: (editContactData.additionalPhones ?? []).filter(Boolean),
                additionalEmails: (editContactData.additionalEmails ?? []).filter(Boolean),
            };
            const res = await fetch(`/api/contacts/${contactId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Impossible de mettre à jour le contact");
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
            setIsEditingContact(false);
            success("Succès", "Contact mis à jour");
        },
        onError: (err: Error) => showError("Erreur", err.message),
    });

    const handleSaveContact = () => saveContactMutation.mutate();

    const saveCompanyMutation = useMutation({
        mutationFn: async () => {
            if (!companyId) throw new Error("Aucune société sélectionnée");
            const res = await fetch(`/api/companies/${companyId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(editCompanyData),
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Impossible de mettre à jour la société");
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
            setIsEditingCompany(false);
            success("Succès", "Société mise à jour");
        },
        onError: (err: Error) => showError("Erreur", err.message),
    });

    const handleSaveCompany = () => saveCompanyMutation.mutate();

    const canSubmit =
        !!newActionResult &&
        !requiresSavedInterlocutorBeforeSubmit &&
        (!textFieldRequiredForResult || newActionNote.trim().length > 0) &&
        // An armed exclusion without a motive would be silently dropped by the
        // API; block here instead, so the SDR sees why the button is disabled.
        (!exclusionPanel.armed || exclusionPanel.reason.trim().length >= 3) &&
        !addActionMutation.isPending;

    const sortedHistoryActions = useMemo(() => {
        const copy = [...actions];
        copy.sort((a, b) => {
            const aCb = isCallbackResult(a.result) ? 1 : 0;
            const bCb = isCallbackResult(b.result) ? 1 : 0;
            if (aCb !== bCb) return bCb - aCb; // callback statuses first
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
        return copy;
    }, [actions, isCallbackResult]);
    const visibleActions = historyExpanded ? sortedHistoryActions : sortedHistoryActions.slice(0, 5);

    // Docked pane: Ctrl / ⌘ + Entrée saves from anywhere in the pane, the note included
    // (and moves on to the next prospect when the page offers it).
    useEffect(() => {
        if (!isOpen || !docked || newActionResult === "ENVOIE_MAIL") return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            if (!canSubmit) return;
            e.preventDefault();
            handleAddAction(!!onValidateAndNext);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    // ── Render guards (after every hook) ───────────────────────────────────────

    if (!isOpen) return null;

    // Docked: the save lives in the pane footer, outside the scroll, on the « Appel » tab.
    const selectedColor = newActionResult ? statusConfig?.statuses?.find((st) => st.code === newActionResult)?.color ?? null : null;
    const paneFooter =
        docked && paneTab === "appel" && newActionResult !== "ENVOIE_MAIL" && !campaignsLoading && campaigns.length > 0 ? (
            <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                    {newActionResult ? (
                        <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-ink">
                            <span className="size-2 shrink-0 rounded-full" style={{ background: selectedColor ?? "var(--ds-line-strong)" }} aria-hidden />
                            <span className="truncate">{statusLabels[newActionResult] ?? newActionResult}</span>
                        </p>
                    ) : (
                        <p className="text-[12.5px] text-ink-3">Choisissez un résultat pour enregistrer</p>
                    )}
                    {newActionResult && (
                        <p className="mt-0.5 text-[11px] text-ink-4">
                            {!canSubmit && textFieldRequiredForResult && !newActionNote.trim() ? (
                                <span className="text-warning-ink">Une note est requise</span>
                            ) : (
                                <>
                                    <Kbd className="h-4 px-1">Ctrl</Kbd> + <Kbd className="h-4 px-1">Entrée</Kbd> pour {onValidateAndNext ? "valider et passer au suivant" : "enregistrer"}
                                </>
                            )}
                        </p>
                    )}
                </div>
                {onValidateAndNext ? (
                    <>
                        <Button type="button" variant="secondary" size="sm" onClick={() => handleAddAction(false)} disabled={!canSubmit} className="shrink-0">
                            Enregistrer
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => handleAddAction(true)}
                            disabled={!canSubmit}
                            isLoading={addActionMutation.isPending}
                            className="shrink-0 gap-1.5"
                        >
                            Valider &amp; suivant
                            <ChevronRight className="size-4" aria-hidden="true" />
                        </Button>
                    </>
                ) : (
                    <Button type="button" variant="primary" size="sm" onClick={() => handleAddAction(false)} disabled={!canSubmit} isLoading={addActionMutation.isPending} className="shrink-0 gap-1.5">
                        <Check className="size-4" aria-hidden="true" />
                        Enregistrer
                    </Button>
                )}
            </div>
        ) : undefined;

    const wrongContact = ["BAD_CONTACT", "MAUVAIS_FAUX", "MAUVAIS_INTERLOCUTEUR"].includes(newActionResult);
    // ── Docked pane: the folded history line and the compact fiche ──
    const startEditContact = () => {
        if (!contact) return;
        setEditContactData({
            firstName: contact.firstName,
            lastName: contact.lastName,
            title: contact.title,
            email: contact.email,
            phone: contact.phone,
            additionalPhones: Array.isArray(contact.additionalPhones) ? contact.additionalPhones : [],
            additionalEmails: Array.isArray(contact.additionalEmails) ? contact.additionalEmails : [],
            linkedin: contact.linkedin,
        });
        setIsEditingContact(true);
    };
    const startEditCompany = () => {
        if (!company) return;
        setEditCompanyData({
            name: company.name,
            industry: company.industry,
            country: company.country,
            website: company.website,
            size: company.size,
            phone: company.phone,
        });
        setIsEditingCompany(true);
    };
    const newestAction = actions.reduce<(typeof actions)[number] | null>(
        (best, a) => (!best || Date.parse(a.createdAt) > Date.parse(best.createdAt) ? a : best),
        null,
    );
    const lastAction = newestAction
        ? { label: statusLabels[newestAction.result] ?? newestAction.result.replaceAll("_", " "), at: newestAction.createdAt, by: newestAction.sdr?.name ?? null }
        : null;
    const headcountText = company ? companyHeadcountText(company.size, company.customData) : null;
    const revenueText = company ? companyRevenueText(company.customData) : null;
    const ficheFacts: FicheFact[] = [];
    if (contact?.title) ficheFacts.push({ label: "Poste", value: contact.title });
    if (company) ficheFacts.push({ label: "Société", value: [company.name, company.industry].filter(Boolean).join(" · ") });
    // The dialled number is in the call strip; the others are listed here once.
    const dialledKey = phoneKeyOf(primaryPhone?.number);
    // A fiche row dials through the softphone like the main button: the call is linked to
    // the fiche and reaches the daily count (a bare tel: link did neither).
    const dialFromFiche = (p: LabelledPhone) => {
        const handled = softphoneDial({
            phone: p.number,
            contactId: p.owner === "company" ? null : contactId,
            companyId,
            campaignId: campaigns[0]?.id ?? null,
            label: p.ownerName ?? displayName,
            sublabel: company?.name && company.name !== (p.ownerName ?? displayName) ? company.name : null,
        });
        if (!handled) window.open(`tel:${p.number}`, "_self");
    };
    const morePhones = labelledPhones.filter((p) => p.key !== dialledKey);
    for (const p of morePhones) ficheFacts.push(phoneFact(p.label, p.number, { note: p.note, onCall: () => dialFromFiche(p) }));
    for (const em of (contact?.additionalEmails ?? []).filter((e) => e && e !== primaryEmail)) {
        ficheFacts.push({ label: "Autre email", value: em, copy: em, href: `mailto:${em}` });
    }
    if (company?.country) ficheFacts.push({ label: "Pays", value: company.country });
    if (headcountText) ficheFacts.push({ label: "Effectif", value: headcountText });
    if (revenueText) ficheFacts.push({ label: "CA", value: revenueText });
    const shownTexts = new Set([headcountText, revenueText].filter(Boolean).map((t) => String(t).trim()));
    const ficheExtras = [contact?.customData, company?.customData].flatMap((data) =>
        data && typeof data === "object"
            ? Object.entries(data as Record<string, unknown>)
                  .filter(([key, v]) => key !== "additionalPhones" && v != null && v !== "" && typeof v !== "object")
                  .filter(([, v]) => !shownTexts.has(String(v).trim()))
                  .map(([key, v]) => ({ label: formatCustomLabel(key), value: String(v) }))
            : [],
    );
    const prospectOriginText = prospectOrigin
        ? `Ajoutée par ${prospectOrigin.addedByName} le ${new Date(prospectOrigin.at).toLocaleDateString("fr-FR")} · ${
              prospectOrigin.source === "REFERRAL" && prospectOrigin.referrer
                  ? `Recommandée par ${prospectOrigin.referrer.label}`
                  : PROSPECT_SOURCE_LABELS[prospectOrigin.source]
          }${prospectOrigin.note ? ` — ${prospectOrigin.note}` : ""}`
        : null;

    const callActions = (
        <>
            {/* ── Quick Action Bar ── (docked: one compact call strip) */}
            {docked ? (
                inPane("appel") && (
                    <ProspectCallStrip
                        embedded={!isEditingContact && !isEditingCompany}
                        phone={primaryPhone?.number ?? null}
                        phoneKind={primaryPhone?.label === "Société" ? "Standard" : "Direct"}
                        who={primaryLabelled?.owner === "colleague" ? primaryLabelled.ownerName : null}
                        hint={standardHint(primaryLabelled, labelledPhones)}
                        live={callHere === "live"}
                        onHangup={softphoneHangup}
                        onCall={() => {
                            if (!primaryPhone) return;
                            const handled = softphoneDial({
                                phone: primaryPhone.number,
                                contactId: primaryPhone.label === "Société" ? null : contactId,
                                companyId,
                                campaignId: campaigns[0]?.id ?? null,
                                label: displayName,
                                sublabel: company?.name && company.name !== displayName ? company.name : null,
                            });
                            if (!handled) window.open(`tel:${primaryPhone.number}`, "_self");
                        }}
                        email={primaryEmail}
                        linkedin={contact?.linkedin ?? null}
                        website={company?.website ?? null}
                    />
                )
            ) : (
                <section
                    aria-label="Actions rapides"
                    className={cn("flex flex-wrap gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200/60", docked && "rounded-xl p-2", !inPane("appel") && "hidden")}
                    style={{ animation: "uadSectionIn 250ms 50ms cubic-bezier(0.16, 1, 0.3, 1) both" }}
                >
                    {primaryPhone && (
                        <button
                            type="button"
                            aria-label={`Appeler ${primaryPhone.number}`}
                            onClick={() => {
                                const handled = softphoneDial({
                                    phone: primaryPhone.number,
                                    contactId: primaryPhone.label === "Société" ? null : contactId,
                                    companyId,
                                    campaignId: campaigns[0]?.id ?? null,
                                    label: displayName,
                                    sublabel: company?.name && company.name !== displayName ? company.name : null,
                                });
                                if (!handled) window.open(`tel:${primaryPhone.number}`, "_self");
                            }}
                            className="flex-1 min-w-[130px] flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl font-semibold text-sm shadow-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 active:scale-[0.98]"
                        >
                            <PhoneCall className="w-4 h-4" aria-hidden="true" />
                            <span>Appeler</span>
                            {primaryPhone.label === "Société" && (
                                <span className="text-xs opacity-75 font-normal">
                                    (société)
                                </span>
                            )}
                        </button>
                    )}

                    {primaryEmail && (
                        <a
                            href={`mailto:${primaryEmail}`}
                            aria-label={`Envoyer un email à ${primaryEmail}`}
                            className="flex-1 min-w-[110px] flex items-center justify-center gap-2 px-4 py-2.5 bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white rounded-xl font-semibold text-sm shadow-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 active:scale-[0.98]"
                        >
                            <Send className="w-4 h-4" aria-hidden="true" />
                            Email
                        </a>
                    )}

                    {(contact?.linkedin || company?.website) && (
                        <a
                            href={
                                contact?.linkedin
                                    ? contact.linkedin.startsWith("http")
                                        ? contact.linkedin
                                        : `https://${contact.linkedin}`
                                    : company?.website?.startsWith("http")
                                        ? company.website
                                        : `https://${company?.website}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={contact?.linkedin ? "Ouvrir le profil LinkedIn" : "Ouvrir le site web"}
                            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-xl font-semibold text-sm shadow-sm hover:shadow-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300 focus-visible:ring-offset-2 active:scale-[0.98]"
                        >
                            {contact?.linkedin ? (
                                <Linkedin className="w-4 h-4 text-blue-600" aria-hidden="true" />
                            ) : (
                                <Globe className="w-4 h-4 text-slate-500" aria-hidden="true" />
                            )}
                            {contact?.linkedin ? "LinkedIn" : "Site web"}
                        </a>
                    )}
                </section>
            )}

        </>
    );

    const ficheSections = (
        <>
            {/* The classic drawer keeps the contact and company tabs. */}
            {!docked && contact && (
                <div
                    role="tablist"
                    aria-label="Informations contact ou société"
                    className="flex gap-1 rounded-xl border border-slate-200/60 bg-slate-100/80 p-1"
                    style={{ animation: "uadSectionIn 250ms 100ms cubic-bezier(0.16, 1, 0.3, 1) both" }}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                            e.preventDefault();
                            const next = activeTab === "contact" ? "company" : "contact";
                            setActiveTab(next);
                            document.getElementById(`tab-${next}`)?.focus();
                        }
                    }}
                >
                    <button
                        role="tab"
                        id="tab-contact"
                        aria-selected={activeTab === "contact"}
                        aria-controls="tabpanel-contact"
                        tabIndex={activeTab === "contact" ? 0 : -1}
                        onClick={() => setActiveTab("contact")}
                        className={cn(
                            "flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-1",
                            "flex-1 gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold",
                            activeTab === "contact" ? "bg-white text-primary-600 shadow-sm ring-1 ring-primary-100" : "text-slate-500 hover:bg-white/50 hover:text-slate-800",
                        )}
                    >
                        <User className="w-4 h-4" aria-hidden="true" />
                        Contact
                    </button>
                    <button
                        role="tab"
                        id="tab-company"
                        aria-selected={activeTab === "company"}
                        aria-controls="tabpanel-company"
                        tabIndex={activeTab === "company" ? 0 : -1}
                        onClick={() => setActiveTab("company")}
                        className={cn(
                            "flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-1",
                            "flex-1 gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold",
                            activeTab === "company" ? "bg-white text-primary-600 shadow-sm ring-1 ring-primary-100" : "text-slate-500 hover:bg-white/50 hover:text-slate-800",
                        )}
                    >
                        <Building2 className="w-4 h-4" aria-hidden="true" />
                        Société
                    </button>
                </div>
            )}

            {/* ── Contact Tab ── */}
            {(docked || activeTab === "contact") && contact && (
                <section
                    id="tabpanel-contact"
                    role={docked ? undefined : "tabpanel"}
                    aria-label={docked ? "Contact" : undefined}
                    aria-labelledby={docked ? undefined : "tab-contact"}
                    tabIndex={docked ? undefined : 0}
                    className={cn("rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 focus-visible:ring-offset-1", docked && "rounded-xl shadow-none", !inPane("appel") && "hidden")}
                    style={{ animation: "uadSectionIn 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
                >
                    {/* Contact header */}
                    <div className="flex items-start gap-4 p-4 border-b border-slate-100 bg-primary-50/30">
                        <div
                            className="w-12 h-12 rounded-xl bg-primary-600 flex items-center justify-center text-base font-bold text-white shadow-sm ring-2 ring-white shrink-0"
                            aria-hidden="true"
                        >
                            {(contact.firstName?.[0] || contact.lastName?.[0] || "?").toUpperCase()}
                        </div>

                        <div className="flex-1 min-w-0">
                            {isEditingContact ? (
                                <div className="space-y-2">
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            value={editContactData.firstName || ""}
                                            onChange={(e) =>
                                                setEditContactData({ ...editContactData, firstName: e.target.value })
                                            }
                                            placeholder="Prénom"
                                            aria-label="Prénom"
                                            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                        />
                                        <input
                                            type="text"
                                            value={editContactData.lastName || ""}
                                            onChange={(e) =>
                                                setEditContactData({ ...editContactData, lastName: e.target.value })
                                            }
                                            placeholder="Nom"
                                            aria-label="Nom de famille"
                                            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                        />
                                    </div>
                                    <input
                                        type="text"
                                        value={editContactData.title || ""}
                                        onChange={(e) =>
                                            setEditContactData({ ...editContactData, title: e.target.value })
                                        }
                                        placeholder="Titre / Poste"
                                        aria-label="Titre ou poste"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                    />
                                </div>
                            ) : (
                                <>
                                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                                        {contact.firstName || ""} {contact.lastName || ""}
                                        {!contact.firstName && !contact.lastName && (
                                            <span className="text-slate-400 italic font-normal">Sans nom</span>
                                        )}
                                    </h3>
                                    {contact.title && (
                                        <p className="text-xs text-slate-500 mt-0.5">{contact.title}</p>
                                    )}
                                    <div className="mt-1.5">
                                        <StatusPill status={contact.status} />
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="flex gap-1 shrink-0">
                            {isEditingContact ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => setIsEditingContact(false)}
                                        disabled={saveContactMutation.isPending}
                                        aria-label="Annuler les modifications"
                                        className="w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                                    >
                                        <X className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleSaveContact}
                                        disabled={saveContactMutation.isPending}
                                        aria-label="Sauvegarder le contact"
                                        className="w-8 h-8 flex items-center justify-center bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                                    >
                                        {saveContactMutation.isPending ? (
                                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                        ) : (
                                            <Save className="w-4 h-4" aria-hidden="true" />
                                        )}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => handleBadContact()}
                                        title="Marquer comme mauvais contact"
                                        aria-label="Marquer comme mauvais contact"
                                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                                    >
                                        <UserX className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={startEditContact}
                                        aria-label="Modifier le contact"
                                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
                                    >
                                        <Pencil className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Contact fields */}
                    <div>
                        {(contact.phone || isEditingContact) && (
                            <InfoRow
                                icon={Phone}
                                iconColor="text-emerald-600"
                                iconBg="bg-emerald-50"
                                label="Téléphone"
                                editing={isEditingContact}
                                action={
                                    !isEditingContact && contact.phone ? (
                                        <CopyButton text={contact.phone} label="Téléphone" />
                                    ) : undefined
                                }
                            >
                                {isEditingContact ? (
                                    <input
                                        type="tel"
                                        value={editContactData.phone || ""}
                                        onChange={(e) =>
                                            setEditContactData({ ...editContactData, phone: e.target.value })
                                        }
                                        placeholder="Numéro de téléphone"
                                        aria-label="Téléphone principal"
                                        className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                    />
                                ) : (
                                    <a
                                        href={`tel:${contact.phone}`}
                                        className="text-sm font-medium text-emerald-600 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400 rounded"
                                    >
                                        {contact.phone}
                                    </a>
                                )}
                            </InfoRow>
                        )}

                        {enableGooglePhoneLookup &&
                            !showCompanyAiEnrichment &&
                            !isEditingContact &&
                            !contactHasPhone &&
                            !companyHasPhone &&
                            company && (
                                <div className="border-b border-slate-100 px-4 py-3">
                                    <GooglePhoneSuggestion
                                        companyId={company.id}
                                        companyName={company.name}
                                        onApplied={handleGooglePhoneApplied}
                                    />
                                </div>
                            )}

                        {(contact.email || isEditingContact) && (
                            <InfoRow
                                icon={Mail}
                                iconColor="text-primary-600"
                                iconBg="bg-primary-50"
                                label="Email"
                                editing={isEditingContact}
                                action={
                                    !isEditingContact && contact.email ? (
                                        <CopyButton text={contact.email} label="Email" />
                                    ) : undefined
                                }
                            >
                                {isEditingContact ? (
                                    <input
                                        type="email"
                                        value={editContactData.email || ""}
                                        onChange={(e) =>
                                            setEditContactData({ ...editContactData, email: e.target.value })
                                        }
                                        placeholder="Adresse email"
                                        aria-label="Email principal"
                                        className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                    />
                                ) : (
                                    <a
                                        href={`mailto:${contact.email}`}
                                        className="text-sm font-medium text-primary-600 hover:underline truncate block focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                    >
                                        {contact.email}
                                    </a>
                                )}
                            </InfoRow>
                        )}

                        {/* Additional phones */}
                        {(isEditingContact
                            ? (editContactData.additionalPhones?.length ?? 0) > 0
                            : Array.isArray(contact.additionalPhones) &&
                            contact.additionalPhones.filter(Boolean).length > 0) && (
                                <div className="px-4 py-3 border-b border-slate-100">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
                                        <Phone className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                                        Autres numéros
                                    </p>
                                    {isEditingContact ? (
                                        <div className="space-y-2">
                                            {(editContactData.additionalPhones ?? []).map((num, idx) => (
                                                <div key={idx} className="flex gap-2">
                                                    <input
                                                        type="tel"
                                                        value={num}
                                                        aria-label={`Numéro supplémentaire ${idx + 1}`}
                                                        onChange={(e) => {
                                                            const next = [...(editContactData.additionalPhones ?? [])];
                                                            next[idx] = e.target.value;
                                                            setEditContactData({ ...editContactData, additionalPhones: next });
                                                        }}
                                                        placeholder="Numéro"
                                                        className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30"
                                                    />
                                                    <button
                                                        type="button"
                                                        aria-label="Supprimer ce numéro"
                                                        onClick={() =>
                                                            setEditContactData({
                                                                ...editContactData,
                                                                additionalPhones: (editContactData.additionalPhones ?? []).filter((_, i) => i !== idx),
                                                            })
                                                        }
                                                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                    </button>
                                                </div>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setEditContactData({
                                                        ...editContactData,
                                                        additionalPhones: [...(editContactData.additionalPhones ?? []), ""],
                                                    })
                                                }
                                                className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-medium mt-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                            >
                                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                                Ajouter un numéro
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {(contact.additionalPhones ?? []).filter(Boolean).map((num, idx) => (
                                                <div
                                                    key={idx}
                                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-100 text-xs"
                                                >
                                                    <a href={`tel:${num}`} className="text-emerald-700 hover:underline font-medium">
                                                        {num}
                                                    </a>
                                                    <CopyButton text={num} label="Numéro" />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        {isEditingContact && (editContactData.additionalPhones?.length ?? 0) === 0 && (
                            <div className="px-4 py-3 border-b border-slate-100">
                                <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2">
                                    Autres numéros
                                </p>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setEditContactData({
                                            ...editContactData,
                                            additionalPhones: [""],
                                        })
                                    }
                                    className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                >
                                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                    Ajouter un numéro
                                </button>
                            </div>
                        )}

                        {/* Additional emails */}
                        {(isEditingContact
                            ? (editContactData.additionalEmails?.length ?? 0) > 0
                            : Array.isArray(contact.additionalEmails) &&
                            contact.additionalEmails.filter(Boolean).length > 0) && (
                                <div className="px-4 py-3 border-b border-slate-100">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
                                        <Mail className="w-3 h-3 text-primary-500" aria-hidden="true" />
                                        Autres emails
                                    </p>
                                    {isEditingContact ? (
                                        <div className="space-y-2">
                                            {(editContactData.additionalEmails ?? []).map((em, idx) => (
                                                <div key={idx} className="flex gap-2">
                                                    <input
                                                        type="email"
                                                        value={em}
                                                        aria-label={`Email supplémentaire ${idx + 1}`}
                                                        onChange={(e) => {
                                                            const next = [...(editContactData.additionalEmails ?? [])];
                                                            next[idx] = e.target.value;
                                                            setEditContactData({ ...editContactData, additionalEmails: next });
                                                        }}
                                                        placeholder="Email"
                                                        className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30"
                                                    />
                                                    <button
                                                        type="button"
                                                        aria-label="Supprimer cet email"
                                                        onClick={() =>
                                                            setEditContactData({
                                                                ...editContactData,
                                                                additionalEmails: (editContactData.additionalEmails ?? []).filter((_, i) => i !== idx),
                                                            })
                                                        }
                                                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                                    </button>
                                                </div>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setEditContactData({
                                                        ...editContactData,
                                                        additionalEmails: [...(editContactData.additionalEmails ?? []), ""],
                                                    })
                                                }
                                                className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-medium mt-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                            >
                                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                                Ajouter un email
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {(contact.additionalEmails ?? []).filter(Boolean).map((em, idx) => (
                                                <div
                                                    key={idx}
                                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary-50 border border-primary-100 text-xs"
                                                >
                                                    <a
                                                        href={`mailto:${em}`}
                                                        className="text-primary-700 hover:underline truncate max-w-[160px]"
                                                    >
                                                        {em}
                                                    </a>
                                                    <CopyButton text={em} label="Email" />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        {isEditingContact && (editContactData.additionalEmails?.length ?? 0) === 0 && (
                            <div className="px-4 py-3 border-b border-slate-100">
                                <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2">
                                    Autres emails
                                </p>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setEditContactData({
                                            ...editContactData,
                                            additionalEmails: [""],
                                        })
                                    }
                                    className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                >
                                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                    Ajouter un email
                                </button>
                            </div>
                        )}

                        {(contact.linkedin || isEditingContact) && (
                            <InfoRow
                                icon={Linkedin}
                                iconColor="text-blue-600"
                                iconBg="bg-blue-50"
                                label="LinkedIn"
                                editing={isEditingContact}
                                action={
                                    !isEditingContact && contact.linkedin ? (
                                        <a
                                            href={
                                                contact.linkedin.startsWith("http")
                                                    ? contact.linkedin
                                                    : `https://${contact.linkedin}`
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label="Ouvrir LinkedIn dans un nouvel onglet"
                                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                        </a>
                                    ) : undefined
                                }
                            >
                                {isEditingContact ? (
                                    <input
                                        type="url"
                                        value={editContactData.linkedin || ""}
                                        onChange={(e) =>
                                            setEditContactData({ ...editContactData, linkedin: e.target.value })
                                        }
                                        placeholder="URL LinkedIn"
                                        aria-label="Profil LinkedIn"
                                        className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-400/30"
                                    />
                                ) : (
                                    <a
                                        href={
                                            contact.linkedin!.startsWith("http")
                                                ? contact.linkedin!
                                                : `https://${contact.linkedin}`
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sm font-medium text-blue-600 hover:underline truncate block focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 rounded"
                                    >
                                        Voir le profil
                                    </a>
                                )}
                            </InfoRow>
                        )}

                        {/* Contact custom data */}
                        {contact.customData &&
                            typeof contact.customData === "object" &&
                            Object.keys(contact.customData).length > 0 &&
                            !isEditingContact && (
                                <div className="px-4 py-3 bg-slate-50/60">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
                                        <FileText className="w-3 h-3" aria-hidden="true" />
                                        Infos supplémentaires
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {Object.entries(contact.customData as Record<string, unknown>).map(
                                            ([key, value]) => {
                                                if (value == null || value === "") return null;
                                                return (
                                                    <div
                                                        key={key}
                                                        className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] text-slate-700"
                                                    >
                                                        <span className="font-semibold text-slate-500 mr-1">
                                                            {formatCustomLabel(key)}:
                                                        </span>
                                                        <span>{String(value)}</span>
                                                    </div>
                                                );
                                            }
                                        )}
                                    </div>
                                </div>
                            )}

                        {!isEditingContact &&
                            !contact.phone &&
                            !contact.email &&
                            !contact.linkedin &&
                            !(contact.additionalPhones?.filter(Boolean).length) &&
                            !(contact.additionalEmails?.filter(Boolean).length) && (
                                <div className="flex flex-col items-center py-8 text-slate-400">
                                    <Info className="w-8 h-8 mb-2 opacity-40" aria-hidden="true" />
                                    <p className="text-sm">Aucune information de contact</p>
                                </div>
                            )}
                    </div>
                </section>
            )}

            {/* ── Company Tab ── */}
            {(docked || activeTab === "company" || !contact) && company && (
                <section
                    id="tabpanel-company"
                    role={docked ? undefined : "tabpanel"}
                    aria-label={docked ? "Entreprise" : undefined}
                    aria-labelledby={docked || !contact ? undefined : "tab-company"}
                    tabIndex={docked ? undefined : 0}
                    className={cn("rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300 focus-visible:ring-offset-1", docked && "rounded-xl shadow-none", !inPane("appel") && "hidden")}
                    style={{ animation: "uadSectionIn 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
                >
                    {/* No contact prompt */}
                    {!contact && (
                        <div className="mx-4 mt-4 rounded-xl border-2 border-dashed border-primary-200 bg-primary-50/50 p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-primary-100 flex items-center justify-center shrink-0">
                                    <User className="w-4 h-4 text-primary-600" aria-hidden="true" />
                                </div>
                                <div>
                                    <p className="font-semibold text-slate-900 text-sm">
                                        Aucun contact associé
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        Ajoutez un contact pour enregistrer des actions.
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2 shrink-0">
                                {canAddProspect && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={() => setShowNewProspect(true)}
                                        className="gap-2"
                                    >
                                        <Building2 className="w-4 h-4" aria-hidden="true" />
                                        Nouvelle société
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="primary"
                                    onClick={() => setShowAddContact(true)}
                                    className="gap-2"
                                >
                                    <Plus className="w-4 h-4" aria-hidden="true" />
                                    Ajouter
                                </Button>
                            </div>
                        </div>
                    )}

                    {/* Company header */}
                    <div className="flex items-start gap-4 p-4 border-b border-slate-100 bg-accent-50/30">
                        <div
                            className="w-12 h-12 rounded-xl bg-accent-600 flex items-center justify-center shrink-0 shadow-sm ring-2 ring-white"
                            aria-hidden="true"
                        >
                            <Building2 className="w-5 h-5 text-white" />
                        </div>
                        <div className="flex-1 min-w-0">
                            {isEditingCompany ? (
                                <div className="space-y-2">
                                    <input
                                        type="text"
                                        value={editCompanyData.name || ""}
                                        onChange={(e) =>
                                            setEditCompanyData({ ...editCompanyData, name: e.target.value })
                                        }
                                        placeholder="Nom de la société"
                                        aria-label="Nom de la société"
                                        className="w-full px-2.5 py-1.5 text-sm font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                    />
                                    <input
                                        type="text"
                                        value={editCompanyData.industry || ""}
                                        onChange={(e) =>
                                            setEditCompanyData({ ...editCompanyData, industry: e.target.value })
                                        }
                                        placeholder="Secteur d'activité"
                                        aria-label="Secteur d'activité"
                                        className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                    />
                                </div>
                            ) : (
                                <>
                                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                                        {company.name}
                                    </h3>
                                    {company.industry && (
                                        <p className="text-xs text-slate-500 mt-0.5">{company.industry}</p>
                                    )}
                                    <div className="mt-1.5">
                                        <StatusPill status={company.status} />
                                    </div>
                                    {prospectOrigin && (
                                        <p className="mt-1.5 text-xs text-ink-3">
                                            Ajoutée par {prospectOrigin.addedByName} le{" "}
                                            {new Date(prospectOrigin.at).toLocaleDateString("fr-FR")}
                                            {" · "}
                                            {prospectOrigin.source === "REFERRAL" && prospectOrigin.referrer
                                                ? `Recommandée par ${prospectOrigin.referrer.label}`
                                                : PROSPECT_SOURCE_LABELS[prospectOrigin.source]}
                                            {prospectOrigin.note ? ` — ${prospectOrigin.note}` : ""}
                                        </p>
                                    )}
                                </>
                            )}
                        </div>
                        <div className="flex gap-1 shrink-0">
                            {isEditingCompany ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => setIsEditingCompany(false)}
                                        disabled={saveCompanyMutation.isPending}
                                        aria-label="Annuler les modifications"
                                        className="w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
                                    >
                                        <X className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleSaveCompany}
                                        disabled={saveCompanyMutation.isPending}
                                        aria-label="Sauvegarder la société"
                                        className="w-8 h-8 flex items-center justify-center bg-accent-600 hover:bg-accent-700 text-white rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-400"
                                    >
                                        {saveCompanyMutation.isPending ? (
                                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                        ) : (
                                            <Save className="w-4 h-4" aria-hidden="true" />
                                        )}
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    onClick={startEditCompany}
                                    aria-label="Modifier la société"
                                    className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-accent-600 hover:bg-accent-50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300"
                                >
                                    <Pencil className="w-4 h-4" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Company fields */}
                    <div>
                        {showCompanyAiEnrichment && !isEditingCompany && (
                            <div className="border-b border-slate-100 px-4 py-3">
                                <CompanyAiEnrichment
                                    companyId={company.id}
                                    company={company}
                                    onApplied={handleGooglePhoneApplied}
                                />
                            </div>
                        )}
                        {(company.phone || isEditingCompany) && (
                            <InfoRow
                                icon={Phone}
                                iconColor="text-emerald-600"
                                iconBg="bg-emerald-50"
                                label="Téléphone"
                                editing={isEditingCompany}
                                action={
                                    !isEditingCompany && company.phone ? (
                                        <CopyButton text={company.phone} label="Téléphone société" />
                                    ) : undefined
                                }
                            >
                                {isEditingCompany ? (
                                    <input
                                        type="tel"
                                        value={editCompanyData.phone || ""}
                                        onChange={(e) =>
                                            setEditCompanyData({ ...editCompanyData, phone: e.target.value })
                                        }
                                        placeholder="Numéro de téléphone"
                                        aria-label="Téléphone de la société"
                                        className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                    />
                                ) : (
                                    <a
                                        href={`tel:${company.phone}`}
                                        className="text-sm font-medium text-emerald-600 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400 rounded"
                                    >
                                        {company.phone}
                                    </a>
                                )}
                            </InfoRow>
                        )}

                        {enableGooglePhoneLookup &&
                            !showCompanyAiEnrichment &&
                            !isEditingCompany &&
                            !companyHasPhone && (
                                <div className="border-b border-slate-100 px-4 py-3">
                                    <GooglePhoneSuggestion
                                        companyId={company.id}
                                        companyName={company.name}
                                        onApplied={handleGooglePhoneApplied}
                                    />
                                </div>
                            )}

                        {(company.website || isEditingCompany) && (
                            <InfoRow
                                icon={Globe}
                                iconColor="text-primary-600"
                                iconBg="bg-primary-50"
                                label="Site web"
                                editing={isEditingCompany}
                                action={
                                    !isEditingCompany && company.website ? (
                                        <a
                                            href={
                                                company.website.startsWith("http")
                                                    ? company.website
                                                    : `https://${company.website}`
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label="Ouvrir le site web dans un nouvel onglet"
                                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                        </a>
                                    ) : undefined
                                }
                            >
                                {isEditingCompany ? (
                                    <input
                                        type="url"
                                        value={editCompanyData.website || ""}
                                        onChange={(e) =>
                                            setEditCompanyData({ ...editCompanyData, website: e.target.value })
                                        }
                                        placeholder="Site web"
                                        aria-label="Site web de la société"
                                        className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                    />
                                ) : (
                                    <a
                                        href={
                                            company.website!.startsWith("http")
                                                ? company.website!
                                                : `https://${company.website}`
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sm font-medium text-primary-600 hover:underline truncate block focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded"
                                    >
                                        {company.website}
                                    </a>
                                )}
                            </InfoRow>
                        )}

                        {/* Country + Size grid */}
                        <div className="grid grid-cols-2 border-b border-slate-100">
                            <div className="flex items-center gap-3 px-4 py-3 border-r border-slate-100 hover:bg-slate-50/60 transition-colors">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                <div className="w-full">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold">Pays</p>
                                    {isEditingCompany ? (
                                        <input
                                            type="text"
                                            value={editCompanyData.country || ""}
                                            onChange={(e) =>
                                                setEditCompanyData({ ...editCompanyData, country: e.target.value })
                                            }
                                            placeholder="Pays"
                                            aria-label="Pays"
                                            className="w-full mt-0.5 px-2 py-1 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                        />
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700">{company.country || "—"}</p>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50/60 transition-colors">
                                <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                <div className="w-full">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold">Effectif</p>
                                    {isEditingCompany ? (
                                        <input
                                            type="text"
                                            value={editCompanyData.size || ""}
                                            onChange={(e) =>
                                                setEditCompanyData({ ...editCompanyData, size: e.target.value })
                                            }
                                            placeholder="Taille"
                                            aria-label="Taille de l'effectif"
                                            className="w-full mt-0.5 px-2 py-1 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-accent-400/30"
                                        />
                                    ) : (
                                        <p className="text-sm font-medium text-slate-700">{companyHeadcountText(company.size, company.customData) || "—"}</p>
                                    )}
                                </div>
                            </div>
                            {/* CA comes from an imported column (#118); shown only when one exists. */}
                            {!isEditingCompany && companyRevenueText(company.customData) && (
                                <div className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50/60 transition-colors">
                                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                    <div className="w-full">
                                        <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold">Chiffre d&apos;affaires</p>
                                        <p className="text-sm font-medium text-slate-700">{companyRevenueText(company.customData)}</p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Company custom data */}
                        {company.customData &&
                            typeof company.customData === "object" &&
                            Object.keys(company.customData).length > 0 &&
                            !isEditingCompany && (
                                <div className="px-4 py-3 bg-slate-50/60">
                                    <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
                                        <FileText className="w-3 h-3" aria-hidden="true" />
                                        Infos supplémentaires
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {Object.entries(company.customData as Record<string, unknown>).map(
                                            ([key, value]) => {
                                                if (value == null || value === "") return null;
                                                return (
                                                    <div
                                                        key={key}
                                                        className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] text-slate-700"
                                                    >
                                                        <span className="font-semibold text-slate-500 mr-1">
                                                            {formatCustomLabel(key)}:
                                                        </span>
                                                        <span>{String(value)}</span>
                                                    </div>
                                                );
                                            }
                                        )}
                                    </div>
                                </div>
                            )}

                        {/* Other contacts */}
                        {company.contacts?.length > 0 && (
                            <div className="px-4 py-3 border-t border-slate-100">
                                <p className="uad-label text-[10px] text-slate-400 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
                                    <Users className="w-3 h-3" aria-hidden="true" />
                                    Autres contacts ({company.contacts.length})
                                </p>
                                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                                    {company.contacts.slice(0, 5).map((c) => (
                                        <div key={c.id} className="rounded-xl border border-slate-100 bg-slate-50 overflow-hidden">
                                            <div
                                                className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-100/70 transition-colors cursor-pointer"
                                                onClick={() => {
                                                    if (expandedCompanyContactId === c.id) {
                                                        onContactSelect?.(c.id);
                                                        return;
                                                    }
                                                    setExpandedCompanyContactId(c.id);
                                                }}
                                                role="button"
                                                tabIndex={0}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                        e.preventDefault();
                                                        if (expandedCompanyContactId === c.id) {
                                                            onContactSelect?.(c.id);
                                                        } else {
                                                            setExpandedCompanyContactId(c.id);
                                                        }
                                                    }
                                                }}
                                            >
                                                <div
                                                    className="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center text-xs font-semibold text-slate-600 shrink-0"
                                                    aria-hidden="true"
                                                >
                                                    {(c.firstName?.[0] || c.lastName?.[0] || "?").toUpperCase()}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-medium text-slate-800 truncate">
                                                        {c.firstName || ""} {c.lastName || ""}
                                                    </p>
                                                    {c.title && (
                                                        <p className="text-xs text-slate-400 truncate">{c.title}</p>
                                                    )}
                                                </div>
                                                {expandedCompanyContactId === c.id ? (
                                                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                                ) : (
                                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                                                )}
                                            </div>
                                            {expandedCompanyContactId === c.id && (
                                                <div className="px-3 pb-2.5 pt-1 border-t border-slate-200 bg-white">
                                                    <div className="space-y-1.5 text-xs text-slate-600">
                                                        <p className="font-medium text-slate-700">
                                                            {`${c.firstName || ""} ${c.lastName || ""}`.trim() || "Sans nom"}
                                                        </p>
                                                        {c.phone && (
                                                            <p className="flex items-center gap-1.5">
                                                                <Phone className="w-3 h-3 text-emerald-500" />
                                                                {c.phone}
                                                            </p>
                                                        )}
                                                        {c.email && (
                                                            <p className="flex items-center gap-1.5">
                                                                <Mail className="w-3 h-3 text-primary-500" />
                                                                {c.email}
                                                            </p>
                                                        )}
                                                        {!c.phone && !c.email && (
                                                            <p className="text-slate-400">Aucun téléphone/email</p>
                                                        )}
                                                    </div>
                                                    <div className="flex items-center gap-1 mt-2" onClick={(e) => e.stopPropagation()}>
                                                        {c.phone && (
                                                            <a
                                                                href={`tel:${c.phone}`}
                                                                aria-label={`Appeler ${c.firstName || c.lastName || "contact"}`}
                                                                className="p-1.5 text-emerald-500 hover:bg-emerald-50 rounded-lg transition-colors"
                                                            >
                                                                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                                                            </a>
                                                        )}
                                                        {c.email && (
                                                            <a
                                                                href={`mailto:${c.email}`}
                                                                aria-label={`Envoyer un email à ${c.firstName || c.lastName || "contact"}`}
                                                                className="p-1.5 text-primary-500 hover:bg-primary-50 rounded-lg transition-colors"
                                                            >
                                                                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                                                            </a>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleBadContact(c.id);
                                                            }}
                                                            title="Mauvais contact"
                                                            aria-label={`Marquer ${c.firstName || c.lastName || "contact"} comme mauvais contact`}
                                                            className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                        >
                                                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowAddContact(true)}
                                    className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-dashed border-primary-200 text-primary-600 hover:bg-primary-50 text-sm font-medium transition-colors"
                                >
                                    <Plus className="w-4 h-4" aria-hidden="true" />
                                    Ajouter un nouveau contact
                                </button>
                                {canAddProspect && (
                                    <button
                                        type="button"
                                        onClick={() => setShowNewProspect(true)}
                                        className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-dashed border-line text-ink-2 hover:bg-surface-2 text-sm font-medium transition-colors"
                                    >
                                        <Building2 className="w-4 h-4" aria-hidden="true" />
                                        Nouvelle société (recommandation, lead entrant)
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </section>
            )}
        </>
    );

    // ── Render ─────────────────────────────────────────────────────────────────

    return (
        <Drawer
            isOpen={isOpen}
            onClose={onClose}
            title={<ProspectIdentity name={contact ? displayName : null} company={company?.name} role={contact?.title} website={company?.website} compact />}
            // Docked: the identity alone (the mission is already chosen in the page toolbar).
            description={missionName && !docked ? `Mission : ${missionName}` : undefined}
            size="lg"
            docked={docked}
            bodyClassName={docked ? "p-0" : undefined}
            footer={paneFooter}

        >
            <style>{`
                @keyframes uadSectionIn {
                    from { opacity: 0; transform: translateY(6px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                @keyframes uadPulse {
                    0%, 100% { opacity: 1; }
                    50% { opacity: 0.5; }
                }
            `}</style>
            {docked && (
                <div className="sticky top-0 z-[2]">
                    <PaneTabs
                        label="Panneau prospect"
                        value={paneTab}
                        onChange={setPaneTab}
                        tabs={[
                            { id: "appel", label: "Appel", icon: PhoneCall, live: callHere === "live" },
                            ...(script ? [{ id: "script" as const, label: "Script", icon: ScrollText }] : []),
                            { id: "sms", label: "SMS", icon: MessageSquareText },
                        ]}
                    />
                </div>
            )}
            <div className={cn(docked && "px-5 pb-8 pt-5")}>
            {loading ? (
                <div className="space-y-5 p-1" role="status" aria-label="Chargement des données">
                    <div className="flex gap-3">
                        <TextSkeleton lines={2} className="flex-1" />
                        <TextSkeleton lines={1} className="w-20" />
                    </div>
                    <ListSkeleton items={3} hasAvatar className="mt-2" />
                    <TextSkeleton lines={4} />
                    <span className="sr-only">Chargement en cours...</span>
                </div>
            ) : (companyId && !company) || (contactId && !contact) ? (
                /* ── Error state ── */
                <div className="flex flex-col items-center justify-center py-20 text-center px-6">
                    <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mb-5 shadow-sm">
                        <AlertCircle className="w-8 h-8 text-amber-500" />
                    </div>
                    <p className="text-slate-800 font-bold text-base mb-1">Données inaccessibles</p>
                    <p className="text-sm text-slate-500 mb-6 max-w-[260px] leading-relaxed">
                        Vérifiez votre connexion et réessayez de charger les données.
                    </p>
                    <Button
                        variant="secondary"
                        onClick={() => {
                            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
                            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
                        }}
                        className="gap-2 shadow-sm"
                    >
                        <RefreshCw className="w-4 h-4" />
                        Réessayer
                    </Button>
                </div>
            ) : (
                <div className={cn("flex flex-col pb-4", docked ? "gap-6" : "gap-4")} role="main" aria-label="Actions sur le contact">

                    {/* An excluded prospect stays open and readable — only the
                        queue drops it. The banner is the first thing read, so
                        nobody calls anyway or files a ticket about a "bug". */}
                    <div className={cn("contents", docked && (paneTab === "script" || paneTab === "sms") && "hidden")}>
                    {activeExclusion && (
                        <ExclusionBanner
                            info={{
                                reason: activeExclusion.reason,
                                createdByName: activeExclusion.createdByName,
                                createdAt: activeExclusion.createdAt,
                                expiresAt: activeExclusion.expiresAt,
                                target: activeExclusion.target,
                            }}
                        />
                    )}

                    {/* Reported absent by the client: read before calling. The RDV
                        view (summary) already shows the absence in full. */}
                    {!summary && <AbsentRdvAlert contactId={contactId} companyId={companyId} />}

                    {summary && (
                        <div style={{ animation: "uadSectionIn 250ms cubic-bezier(0.16, 1, 0.3, 1)" }}>
                            {summary}
                        </div>
                    )}
                    </div>

                    {!docked && !activeExclusion && company && (
                        <div className={cn("flex justify-end -mb-2", !inPane("appel") && "hidden")}>
                            <button
                                type="button"
                                onClick={() => setExcludeDialogOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors"
                                title={contactId ? "Blacklister ce contact ou toute la société" : "Blacklister cette société"}
                            >
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                Blacklister
                            </button>
                        </div>
                    )}

                    <div className={cn(docked && "order-1", !inPane("appel") && "hidden")}>
                        <HistoryFold folded={docked} count={actions.length} last={lastAction} loading={actionsLoading}>
                        <ActivityTimeline companyId={companyId ?? undefined} events={actionsToEvents(actions,statusLabels,callbackResultCodes)} loading={actionsLoading} truncated={actions.length >= ACTIONS_HISTORY_LIMIT} />
                        <details className="sdr-history-management"><summary>Gérer les activités · modifier ou supprimer</summary>
                    {/* ── Unified history section (moved to top) ── */}
                    <section
                        aria-label="Historique des actions"
                        className={cn("rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden", docked && "order-3 rounded-xl shadow-none", !inPane("appel") && "hidden")}
                        style={{ animation: "uadSectionIn 250ms cubic-bezier(0.16, 1, 0.3, 1)" }}
                    >
                        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 bg-slate-50">
                            <div
                                className="w-7 h-7 rounded-lg bg-slate-800 flex items-center justify-center shadow-sm"
                                aria-hidden="true"
                            >
                                <History className="w-3.5 h-3.5 text-white" />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-sm font-bold text-slate-900" id="history-heading">Historique</h2>
                                <p className="text-[11px] text-slate-500">Dernieres interactions et contextes utiles</p>
                            </div>
                            {actionsLoading && (
                                <div className="ml-1 w-3.5 h-3.5 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" aria-hidden="true" />
                            )}
                            {actions.length > 0 && (
                                <span
                                    className="ml-auto text-xs font-bold text-primary-600 bg-primary-50 border border-primary-100 rounded-full px-2.5 py-0.5 tabular-nums"
                                    aria-label={`${actions.length} action${actions.length > 1 ? "s" : ""}`}
                                >
                                    {actions.length}
                                </span>
                            )}
                        </div>

                        {hasPriorCall && (
                            <div className="mx-4 mt-4 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                                <div className="flex items-center gap-2">
                                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-semibold">
                                        <PhoneCall className="w-3 h-3" aria-hidden="true" />
                                        <span>Déjà appelé</span>
                                    </div>
                                    <p className="text-[11px] text-emerald-800">
                                        Un ou plusieurs appels ont déjà eu lieu avec {contactId ? "ce contact ou sa société" : "cette société"}.
                                    </p>
                                </div>
                                {priorCallActions.length > 0 && (
                                    <ul className="mt-1.5 space-y-0.5 text-[11px] text-emerald-800">
                                        {priorCallActions.map((a) => (
                                            <li key={a.id} className="flex items-center gap-1.5 flex-wrap">
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" />
                                                <span className="font-semibold">{renderStatusWithHint(a.result)}</span>
                                                <span className="text-emerald-800/70">
                                                    ·{" "}
                                                    {new Date(a.createdAt).toLocaleDateString("fr-FR", {
                                                        day: "2-digit",
                                                        month: "2-digit",
                                                    })}{" "}
                                                    {new Date(a.createdAt).toLocaleTimeString("fr-FR", {
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                    })}
                                                </span>
                                                {a.sdr?.name && (
                                                    <span className="text-emerald-800/70">
                                                        · par <span className="font-medium">{a.sdr.name}</span>
                                                    </span>
                                                )}
                                                {getHistoryOrigin(a) && (
                                                    <span className="text-emerald-800/70">· {getHistoryOrigin(a)}</span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        )}

                        <div className="p-4" aria-live="polite">
                            {actionsLoading ? (
                                <div role="status" aria-label="Chargement de l'historique">
                                    <ListSkeleton items={3} hasAvatar={false} className="py-1" />
                                    <span className="sr-only">Chargement de l’historique…</span>
                                </div>
                            ) : actions.length === 0 ? (
                                <div className="flex flex-col items-center py-10 text-slate-400">
                                    <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mb-3 shadow-sm">
                                        <History className="w-6 h-6 text-slate-300" aria-hidden="true" />
                                    </div>
                                    <p className="text-sm font-medium text-slate-500">Aucune action enregistrée</p>
                                    <p className="text-xs text-slate-400 mt-1 max-w-[200px] text-center leading-relaxed">
                                        Utilisez le formulaire ci-dessous pour enregistrer votre première action
                                    </p>
                                </div>
                            ) : (
                                <>
                                    <ol className="space-y-2 pl-5 relative" aria-label="Liste des actions">
                                        {/* Vertical timeline line */}
                                        <div
                                            className="absolute top-3 bottom-3 left-[9px] w-[2px] bg-slate-200 rounded-full"
                                            aria-hidden="true"
                                        />

                                        {visibleActions.map((a, index) => {
                                            const cfg =
                                                RESULT_CHIP_CONFIG[a.result] ||
                                                RESULT_CHIP_CONFIG.NO_RESPONSE;
                                            const Icon = cfg.icon;
                                            const isExpanded = expandedNotes.has(a.id);
                                            const noteText = a.note;
                                            const hasLongNote = noteText && noteText.length > 80;
                                            const hasContent = !!a.note?.trim();
                                            const isMeetingResultItem = a.result === "MEETING_BOOKED" || a.result === "MEETING_CANCELLED";
                                            const isEditingThis = editingActionId === a.id;

                                            return (
                                                <li
                                                    key={a.id}
                                                    className="relative pb-3 last:pb-0"
                                                >
                                                    {/* Timeline dot */}
                                                    <div
                                                        className={cn(
                                                            "absolute left-[-20px] top-2.5 w-4 h-4 rounded-full border-2 border-white shadow-md z-10 flex items-center justify-center ring-1 ring-black/5",
                                                            cfg.dot
                                                        )}
                                                        aria-hidden="true"
                                                    >
                                                        <Icon className="w-2.5 h-2.5 text-white" />
                                                    </div>

                                                    {/* Card */}
                                                    <div
                                                        className={cn(
                                                            "rounded-2xl border transition-all duration-200",
                                                            cfg.border,
                                                            "bg-white/95 hover:shadow-sm"
                                                        )}
                                                    >
                                                        {/* Header row — clickable if has content */}
                                                        <button
                                                            type="button"
                                                            className={cn(
                                                                "w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left rounded-2xl transition-colors",
                                                                hasContent
                                                                    ? "cursor-pointer hover:bg-slate-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-300"
                                                                    : "cursor-default"
                                                            )}
                                                            onClick={() => hasContent && toggleNoteExpand(a.id)}
                                                            aria-expanded={hasContent ? isExpanded : undefined}
                                                            aria-label={
                                                                hasContent
                                                                    ? isExpanded
                                                                        ? `Masquer les détails de ${statusLabels[a.result] ?? a.result}`
                                                                        : `Voir les détails de ${statusLabels[a.result] ?? a.result}`
                                                                    : undefined
                                                            }
                                                            disabled={!hasContent}
                                                        >
                                                            <div className="flex-1 min-w-0 space-y-1">
                                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                                    <span
                                                                        className={cn(
                                                                            "text-sm font-semibold",
                                                                            cfg.text
                                                                        )}
                                                                    >
                                                                        {renderStatusWithHint(a.result)}
                                                                    </span>
                                                                    {a.channel && (
                                                                        <span className={cn(
                                                                            "inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded",
                                                                            a.channel === "CALL" ? "bg-emerald-50 text-emerald-600" :
                                                                            a.channel === "EMAIL" ? "bg-blue-50 text-blue-600" :
                                                                            "bg-sky-50 text-sky-600"
                                                                        )}>
                                                                            {a.channel === "CALL" ? <PhoneCall className="w-2.5 h-2.5" /> :
                                                                             a.channel === "EMAIL" ? <Mail className="w-2.5 h-2.5" /> :
                                                                             <Linkedin className="w-2.5 h-2.5" />}
                                                                            {a.channel === "CALL" ? "Appel" : a.channel === "EMAIL" ? "Email" : "LinkedIn"}
                                                                        </span>
                                                                    )}
                                                                    {a.campaign?.name && (
                                                                        <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-md font-medium truncate max-w-[120px]">
                                                                            {a.campaign.name}
                                                                        </span>
                                                                    )}
                                                                    {a.sdr?.name && (
                                                                        <span className="text-[10px] text-primary-600 font-medium bg-primary-50 px-1.5 py-0.5 rounded-md">
                                                                            {a.sdr.name}
                                                                        </span>
                                                                    )}
                                                                    {getHistoryOrigin(a) && (
                                                                        <span className="text-[10px] text-amber-700 font-medium bg-amber-50 px-1.5 py-0.5 rounded-md truncate max-w-[180px]">
                                                                            {getHistoryOrigin(a)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {a.callbackDate && (a.result === "MEETING_BOOKED" || isCallbackResult(a.result)) ? (
                                                                    <div className="flex flex-col">
                                                                        <time
                                                                            dateTime={a.callbackDate}
                                                                            className="text-[11px] text-primary-500 font-semibold"
                                                                        >
                                                                            {a.result === "MEETING_BOOKED" ? "RDV " : "Rappel "}
                                                                            {new Date(a.callbackDate).toLocaleDateString("fr-FR", {
                                                                                day: "2-digit",
                                                                                month: "short",
                                                                                year: "numeric",
                                                                                hour: "2-digit",
                                                                                minute: "2-digit",
                                                                            })}
                                                                        </time>
                                                                        <time
                                                                            dateTime={a.createdAt}
                                                                            className="text-[10px] text-slate-400"
                                                                        >
                                                                            créé le {new Date(a.createdAt).toLocaleDateString("fr-FR", {
                                                                                day: "2-digit",
                                                                                month: "short",
                                                                            })}
                                                                        </time>
                                                                    </div>
                                                                ) : (
                                                                    <time
                                                                        dateTime={a.createdAt}
                                                                        className="text-[11px] text-slate-400 font-medium"
                                                                    >
                                                                        {new Date(a.createdAt).toLocaleDateString("fr-FR", {
                                                                            day: "2-digit",
                                                                            month: "short",
                                                                            year: "numeric",
                                                                            hour: "2-digit",
                                                                            minute: "2-digit",
                                                                        })}
                                                                    </time>
                                                                )}
                                                            </div>
                                                            {hasContent && (
                                                                <ChevronDown
                                                                    className={cn(
                                                                        "w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200",
                                                                        isExpanded && "rotate-180"
                                                                    )}
                                                                    aria-hidden="true"
                                                                />
                                                            )}
                                                        </button>

                                                        {/* Physical RDV: the address opens straight in Google Maps (outside the header button — no link inside a button) */}
                                                        {a.result === "MEETING_BOOKED" && (!a.meetingType || a.meetingType === "PHYSIQUE") && a.meetingAddress?.trim() && (
                                                            <a
                                                                href={getGoogleMapsUrl(a.meetingAddress)}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title="Ouvrir dans Google Maps"
                                                                className="mx-3.5 mb-3 -mt-1 flex items-start gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-800 transition-colors hover:border-emerald-200 hover:bg-emerald-50"
                                                            >
                                                                <MapPin className="w-3 h-3 mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                                                                <span className="min-w-0 flex-1 break-words font-medium">{a.meetingAddress}</span>
                                                                <ExternalLink className="w-3 h-3 mt-0.5 shrink-0 text-emerald-500" aria-hidden="true" />
                                                            </a>
                                                        )}

                                                        {/* Expandable note content */}
                                                        {hasContent && isExpanded && !isEditingThis && (
                                                            <div className="px-3.5 pb-3.5 pt-0 border-t border-slate-100 space-y-2">
                                                                {a.note && (
                                                                    <p className="text-xs text-slate-600 whitespace-pre-wrap leading-relaxed pt-2">
                                                                        {a.note}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Inline edit: fix the status/note on this entry without creating a duplicate */}
                                                        {!isMeetingResultItem && isEditingThis && (
                                                            <div className="px-3.5 pb-3.5 pt-3 border-t border-slate-100 space-y-2.5">
                                                                <Select
                                                                    options={statusOptions}
                                                                    value={editActionResult}
                                                                    onChange={setEditActionResult}
                                                                    placeholder="Statut"
                                                                />
                                                                <textarea
                                                                    value={editActionNote}
                                                                    onChange={(e) => setEditActionNote(e.target.value)}
                                                                    placeholder="Note (optionnel)"
                                                                    rows={2}
                                                                    className="w-full min-h-[56px] px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                                                />
                                                                <div className="flex items-center justify-end gap-2 pt-0.5">
                                                                    <Button variant="ghost" size="sm" onClick={cancelEditAction} disabled={updateActionMutation.isPending}>
                                                                        Annuler
                                                                    </Button>
                                                                    <Button
                                                                        size="sm"
                                                                        onClick={handleSaveEditAction}
                                                                        disabled={!editActionResult || updateActionMutation.isPending}
                                                                        className="gap-1.5"
                                                                    >
                                                                        {updateActionMutation.isPending ? (
                                                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                        ) : (
                                                                            <Save className="w-3.5 h-3.5" />
                                                                        )}
                                                                        Enregistrer
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Fix status / remove duplicate — not for meetings (managed from the RDV pages) */}
                                                        {!isMeetingResultItem && !isEditingThis && (
                                                            <div className="flex items-center justify-end gap-1 px-2 pb-1.5 -mt-1">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => startEditAction(a)}
                                                                    aria-label={`Modifier le statut « ${statusLabels[a.result] ?? a.result} »`}
                                                                    className="flex items-center gap-1 px-1.5 py-1 text-[10px] font-semibold text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                                                                >
                                                                    <Pencil className="w-3 h-3" aria-hidden="true" />
                                                                    Modifier
                                                                </button>
                                                                {isManager && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setDeleteConfirmActionId(a.id)}
                                                                        aria-label={`Supprimer l'action « ${statusLabels[a.result] ?? a.result} »`}
                                                                        className="flex items-center gap-1 px-1.5 py-1 text-[10px] font-semibold text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                                    >
                                                                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                                                                        Supprimer
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ol>

                                    {/* Show more / less */}
                                    {actions.length > 5 && (
                                        <button
                                            type="button"
                                            onClick={() => setHistoryExpanded((v) => !v)}
                                            className="mt-3 w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-primary-600 hover:text-primary-700 py-2.5 rounded-xl bg-primary-50/40 hover:bg-primary-50 border border-primary-100 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300 hover:border-primary-200 active:scale-[0.99]"
                                        >
                                            {historyExpanded ? (
                                                <>
                                                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                                    Voir moins
                                                </>
                                            ) : (
                                                <>
                                                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                                    Voir {actions.length - 5} action{actions.length - 5 > 1 ? "s" : ""} de plus
                                                </>
                                            )}
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    </section>

                        </details>
                        </HistoryFold>
                    </div>

                    {!docked && !summary && callActions}
                    {!docked && !summary && ficheSections}

                    {/* ── Record Action Section ── */}
                    <section
                        aria-label="Enregistrer une action"
                        className={cn(
                            "rounded-2xl border border-primary-100 bg-white shadow-sm overflow-hidden ring-1 ring-primary-50",
                            // Result first; overflow-clip (not hidden) keeps the save bar sticky.
                            docked && "order-3 rounded-none border-0 bg-transparent shadow-none ring-0 !overflow-visible",
                            !inPane("appel") && "hidden",
                        )}
                        style={{ animation: "uadSectionIn 250ms 150ms cubic-bezier(0.16, 1, 0.3, 1) both" }}
                    >
                        <div className={cn("flex items-center gap-3 px-4 py-3.5 border-b border-primary-100 bg-primary-50/50", docked && "hidden")}>
                            <div
                                className="w-7 h-7 rounded-lg bg-primary-600 flex items-center justify-center shadow-sm"
                                aria-hidden="true"
                            >
                                <MessageSquare className="w-3.5 h-3.5 text-white" />
                            </div>
                            <h2 className="text-sm font-bold text-slate-900" id="record-action-heading">Enregistrer une action</h2>
                            {newActionResult && (
                                <span className="ml-auto text-[10px] font-semibold text-primary-500 bg-primary-50 border border-primary-100 px-2 py-0.5 rounded-full">
                                    {statusLabels[newActionResult] ?? newActionResult}
                                </span>
                            )}
                        </div>

                        <div className={docked ? "p-0" : "p-4"}>
                            {company && wrongContact && <AccountMap company={company} contacts={company.contacts ?? []} selectedId={contactId} actions={actions} labels={statusLabels} wrongContact onSelect={onContactSelect} />}
                            {campaignsLoading ? (
                                <div className="space-y-3 py-2">
                                    <TextSkeleton lines={1} className="h-9 w-full" />
                                    <TextSkeleton lines={2} />
                                </div>
                            ) : campaigns.length === 0 ? (
                                <p className="text-sm text-slate-500 py-4 text-center">
                                    Aucune campagne disponible pour cette mission.
                                </p>
                            ) : (
                                <div className={docked ? "space-y-6" : "space-y-4"}>
                                    {/* All configured results are visible. Keys 1–6 select the first six. */}
                                    {docked ? (
                                        <div>
                                            <div className="mb-2.5 flex items-baseline justify-between gap-3">
                                                <h3 className="text-[13px] font-semibold text-ink">
                                                    Résultat de l&apos;appel<span className="sr-only"> (obligatoire)</span>
                                                </h3>
                                                <span className="text-[11.5px] text-ink-4">
                                                    Touches <Kbd className="h-4 min-w-4 px-1">1</Kbd>–<Kbd className="h-4 min-w-4 px-1">6</Kbd>
                                                </span>
                                            </div>
                                            <ResultPicker
                                                options={statusOptions}
                                                value={newActionResult}
                                                keys={paneTab === "appel"}
                                                colorFor={(code) => statusConfig?.statuses?.find((st) => st.code === code)?.color ?? null}
                                                onChange={(code) => {
                                                    setNewActionResult(code);
                                                    if (getRequiresNote(code)) setTimeout(() => noteRef.current?.focus(), 0);
                                                }}
                                            />
                                        </div>
                                    ) : (
                                        <fieldset>
                                            <legend className="text-xs font-bold text-slate-700 mb-2.5 uppercase tracking-wider flex items-center gap-1.5">
                                                Résultat <span className="text-red-500" aria-hidden="true">*</span>
                                                <span className="sr-only">(obligatoire)</span>
                                            </legend>
                                            <div
                                                className="flex flex-wrap gap-2"
                                                role="radiogroup"
                                                aria-label="Sélectionnez le résultat de l'action"
                                                aria-required="true"
                                            >
                                                {statusOptions.map((opt) => {
                                                    const cfg =
                                                        RESULT_CHIP_CONFIG[opt.value] ||
                                                        RESULT_CHIP_CONFIG.NO_RESPONSE;
                                                    const Icon = cfg.icon;
                                                    const isSelected = newActionResult === opt.value;
                                                    const chipButton = (
                                                        <button
                                                            key={opt.value}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={isSelected}
                                                            onClick={() => {
                                                                setNewActionResult(opt.value);
                                                            }}
                                                            className={cn(
                                                                "flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1",
                                                                isSelected
                                                                    ? cn(
                                                                        cfg.selectedBg,
                                                                        cfg.selectedText,
                                                                        cfg.selectedBorder,
                                                                        "ring-1 shadow-sm scale-[1.02]",
                                                                        `focus-visible:ring-${cfg.dot.replace("bg-", "")}`
                                                                    )
                                                                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50 hover:shadow-sm active:scale-[0.98]"
                                                            )}
                                                        >
                                                            <Icon
                                                                className={cn("w-3.5 h-3.5 shrink-0", isSelected ? cfg.selectedText : "text-slate-400")}
                                                                aria-hidden="true"
                                                            />
                                                            {opt.label}
                                                        </button>
                                                    );
                                                    if (!opt.title) return chipButton;
                                                    return (
                                                        <Tooltip
                                                            key={`${opt.value}-tooltip`}
                                                            position="top"
                                                            maxWidth="max-w-sm"
                                                            content={
                                                                <div className="space-y-1">
                                                                    {opt.title.split("\n").map((line, idx) => (
                                                                        <p key={`${opt.value}-${idx}`} className="text-xs leading-relaxed">
                                                                            {line}
                                                                        </p>
                                                                    ))}
                                                                </div>
                                                            }
                                                        >
                                                            {chipButton}
                                                        </Tooltip>
                                                    );
                                                })}
                                            </div>
                                        </fieldset>
                                    )}

                                    {/* ── Inline email panel: mailbox + template picker ── */}
                                    {newActionResult === "ENVOIE_MAIL" && (
                                        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
                                            <div className="flex items-center gap-2 mb-0.5">
                                                <Mail className="w-4 h-4 text-blue-600" aria-hidden="true" />
                                                <span className="text-sm font-semibold text-blue-800">Envoyer un email</span>
                                            </div>

                                            {/* Recipient display */}
                                            {contact?.email ? (
                                                <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
                                                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                    <span className="font-medium text-slate-700">À :</span>
                                                    <span className="truncate">{contact.email}</span>
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-2 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                    Ce contact n&apos;a pas d&apos;adresse email enregistrée
                                                </div>
                                            )}

                                            {/* Mailbox selector */}
                                            <div>
                                                <label className="block text-xs font-semibold text-slate-600 mb-1">Boîte d&apos;envoi <span className="text-red-500">*</span></label>
                                                {emailMailboxesLoading ? (
                                                    <div className="flex items-center gap-2 text-xs text-slate-500 py-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement...</div>
                                                ) : emailMailboxes.length === 0 ? (
                                                    <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
                                                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                        Aucune boîte mail configurée
                                                    </div>
                                                ) : (
                                                    <select
                                                        value={emailSelectedMailboxId}
                                                        onChange={e => setEmailSelectedMailboxId(e.target.value)}
                                                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-400/40 focus:border-blue-400"
                                                    >
                                                        {emailMailboxes.map(mb => (
                                                            <option key={mb.id} value={mb.id}>
                                                                {mb.displayName ? `${mb.displayName} <${mb.email}>` : mb.email}
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>

                                            {/* Template selector */}
                                            <div>
                                                <label className="block text-xs font-semibold text-slate-600 mb-1">Template <span className="text-red-500">*</span></label>
                                                {emailTemplatesLoading ? (
                                                    <div className="flex items-center gap-2 text-xs text-slate-500 py-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement des templates...</div>
                                                ) : emailTemplates.length === 0 ? (
                                                    <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
                                                        <FileText className="w-3.5 h-3.5 shrink-0" />
                                                        Aucun template assigné à cette mission
                                                    </div>
                                                ) : (
                                                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                                                        {emailTemplates.map(mt => {
                                                            const isSelected = emailSelectedTemplateId === mt.templateId;
                                                            const isPreviewing = emailPreviewTemplateId === mt.templateId;
                                                            const catColors: Record<string, string> = {
                                                                OUTREACH: "bg-blue-100 text-blue-700",
                                                                FOLLOW_UP: "bg-amber-100 text-amber-700",
                                                                NURTURE: "bg-accent-100 text-accent-700",
                                                                CLOSING: "bg-emerald-100 text-emerald-700",
                                                                OTHER: "bg-slate-100 text-slate-600",
                                                            };
                                                            return (
                                                                <div key={mt.id}>
                                                                    <div
                                                                        role="button"
                                                                        tabIndex={0}
                                                                        onClick={() => {
                                                                            setEmailSelectedTemplateId(mt.templateId);
                                                                            setEmailPreviewTemplateId("");
                                                                        }}
                                                                        onKeyDown={e => e.key === "Enter" && setEmailSelectedTemplateId(mt.templateId)}
                                                                        className={cn(
                                                                            "flex items-start gap-2.5 px-3 py-2.5 rounded-lg border cursor-pointer transition-all",
                                                                            isSelected
                                                                                ? "border-blue-400 bg-blue-50 ring-1 ring-blue-300"
                                                                                : "border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/40"
                                                                        )}
                                                                    >
                                                                        <div className={cn("mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center transition-all", isSelected ? "border-blue-500 bg-blue-500" : "border-slate-300")}>
                                                                            {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                                                        </div>
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                                <span className="text-sm font-medium text-slate-800 truncate">{mt.template.name}</span>
                                                                                <span className={cn("text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0", catColors[mt.template.category] ?? catColors.OTHER)}>
                                                                                    {mt.template.category}
                                                                                </span>
                                                                            </div>
                                                                            <p className="text-xs text-slate-500 truncate mt-0.5">Objet : {mt.template.subject}</p>
                                                                        </div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={e => { e.stopPropagation(); setEmailPreviewTemplateId(isPreviewing ? "" : mt.templateId); }}
                                                                            className="shrink-0 p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                                                                            title={isPreviewing ? "Masquer l'aperçu" : "Voir l'aperçu"}
                                                                        >
                                                                            {isPreviewing ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                                                        </button>
                                                                    </div>
                                                                    {isPreviewing && (
                                                                        <div className="mt-1 border border-blue-200 rounded-lg overflow-hidden">
                                                                            <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex items-center gap-1.5">
                                                                                <div className="w-2 h-2 rounded-full bg-red-400" /><div className="w-2 h-2 rounded-full bg-amber-400" /><div className="w-2 h-2 rounded-full bg-emerald-400" />
                                                                                <span className="text-[11px] text-slate-500 ml-1">Aperçu</span>
                                                                            </div>
                                                                            <div
                                                                                className="bg-white p-3 max-h-48 overflow-y-auto text-sm prose prose-sm max-w-none"
                                                                                style={{ fontFamily: "Arial, sans-serif", fontSize: "13px", lineHeight: "1.5" }}
                                                                                dangerouslySetInnerHTML={{ __html: mt.template.bodyHtml }}
                                                                            />
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Send button */}
                                            <div className="flex gap-2 pt-1 border-t border-blue-200">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSendEmailAndRecord(false)}
                                                    disabled={sendEmailMutation.isPending || !contact?.email || !emailSelectedMailboxId || !getChosenTemplateId()}
                                                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-primary-600 hover:bg-primary-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-all"
                                                >
                                                    {sendEmailMutation.isPending ? (
                                                        <><Loader2 className="w-4 h-4 animate-spin" /> Envoi...</>
                                                    ) : (
                                                        <><Send className="w-4 h-4" /> Envoyer l&apos;email</>
                                                    )}
                                                </button>
                                                {onValidateAndNext && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSendEmailAndRecord(true)}
                                                        disabled={sendEmailMutation.isPending || !contact?.email || !emailSelectedMailboxId || !getChosenTemplateId()}
                                                        className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-all"
                                                    >
                                                        {sendEmailMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChevronRight className="w-4 h-4" />}
                                                        Envoyer &amp; Suivant
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Contextual: callback date */}
                                    {isCallbackResult(newActionResult) && (
                                        <div
                                            role="group"
                                            aria-label="Date de rappel"
                                            className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5"
                                        >
                                            <DateTimePicker
                                                label="Date de rappel"
                                                value={newCallbackDateValue}
                                                onChange={setNewCallbackDateValue}
                                                placeholder="Choisir date et heure du rappel…"
                                                triggerClassName="border-amber-200 focus:ring-amber-400/40 focus:border-amber-400"
                                            />
                                            <p className="text-xs text-slate-500 mt-1.5 flex items-center gap-1">
                                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                                Optionnel. Vous pouvez aussi indiquer la date dans la note.
                                            </p>
                                        </div>
                                    )}

                                    {/* Contextual: meeting booking — always shown for MEETING_BOOKED */}
                                    {newActionResult === "MEETING_BOOKED" && (
                                        <div className="rounded-xl border border-primary-200 bg-primary-50/50 p-3.5 space-y-3">
                                            {/* Booking: in the client calendar when there is one, by hand otherwise */}
                                            {canOpenBooking && (
                                                <>
                                                    <p className="text-xs text-primary-700">
                                                        {hasClientCalendar
                                                            ? "Réservez le créneau dans le calendrier : le RDV est enregistré à la confirmation."
                                                            : "Ce client n'a pas de calendrier : renseignez la date, le type et le lieu du RDV, il est enregistré dans le CRM."}
                                                    </p>
                                                    <Button
                                                        type="button"
                                                        variant="secondary"
                                                        onClick={() => setShowBookingDrawer(true)}
                                                        className="gap-2 w-full"
                                                    >
                                                        <Calendar className="w-4 h-4" aria-hidden="true" />
                                                        {hasClientCalendar ? "Ouvrir le calendrier client" : "Saisir le RDV"}
                                                    </Button>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {newActionResult === "MAUVAIS_INTERLOCUTEUR" && (
                                        <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 space-y-3">
                                            <div className="flex items-start gap-2">
                                                <Info className="w-4 h-4 text-rose-600 mt-0.5" aria-hidden="true" />
                                                <div>
                                                    <p className="text-sm font-semibold text-rose-800">Ajouter le bon contact</p>
                                                    <p className="text-xs text-rose-700/90">
                                                        Renseignez les informations du bon interlocuteur puis enregistrez-le.
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                <input
                                                    value={newInterlocutorContact.firstName}
                                                    onChange={(e) => {
                                                        setInterlocutorContactSaved(false);
                                                        setNewInterlocutorContact((prev) => ({ ...prev, firstName: e.target.value }));
                                                    }}
                                                    placeholder="Prénom"
                                                    className="w-full px-3 py-2 text-sm border border-rose-200 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400/30 focus:border-rose-400"
                                                />
                                                <input
                                                    value={newInterlocutorContact.lastName}
                                                    onChange={(e) => {
                                                        setInterlocutorContactSaved(false);
                                                        setNewInterlocutorContact((prev) => ({ ...prev, lastName: e.target.value }));
                                                    }}
                                                    placeholder="Nom"
                                                    className="w-full px-3 py-2 text-sm border border-rose-200 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400/30 focus:border-rose-400"
                                                />
                                                <input
                                                    value={newInterlocutorContact.phone}
                                                    onChange={(e) => {
                                                        setInterlocutorContactSaved(false);
                                                        setNewInterlocutorContact((prev) => ({ ...prev, phone: e.target.value }));
                                                    }}
                                                    placeholder="Téléphone"
                                                    className="w-full px-3 py-2 text-sm border border-rose-200 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400/30 focus:border-rose-400"
                                                />
                                                <input
                                                    type="email"
                                                    value={newInterlocutorContact.email}
                                                    onChange={(e) => {
                                                        setInterlocutorContactSaved(false);
                                                        setNewInterlocutorContact((prev) => ({ ...prev, email: e.target.value }));
                                                    }}
                                                    placeholder="Email"
                                                    className="w-full px-3 py-2 text-sm border border-rose-200 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-400/30 focus:border-rose-400"
                                                />
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="text-[11px] text-rose-700/80">
                                                    Renseignez au moins un nom (prénom/nom) et un canal (téléphone/email).
                                                </p>
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    onClick={() => createInterlocutorContactMutation.mutate()}
                                                    disabled={!canCreateInterlocutorContact}
                                                    isLoading={createInterlocutorContactMutation.isPending}
                                                    className="gap-2 shrink-0 border-rose-300 text-rose-700 hover:bg-rose-100"
                                                >
                                                    <Save className="w-4 h-4" aria-hidden="true" />
                                                    Sauvegarder le contact
                                                </Button>
                                            </div>
                                            {requiresSavedInterlocutorBeforeSubmit && (
                                                <p className="text-[11px] text-rose-700">
                                                    Sauvegardez d&apos;abord le nouveau contact pour pouvoir enregistrer l&apos;action.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    {/* Note */}
                                    {newActionResult !== "ENVOIE_MAIL" && (
                                    <div>
                                        <label
                                            htmlFor="action-note"
                                            className={cn(
                                                "block",
                                                docked ? "mb-2 text-[13px] font-semibold text-ink" : "text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider",
                                            )}
                                        >
                                            {isRefusalResult ? "Raison du refus" : isOutOfTargetResult ? "Raison du hors cible" : "Note"}
                                            {textFieldRequiredForResult && (
                                                <span className="text-red-500 ml-1" aria-hidden="true">*</span>
                                            )}
                                            {textFieldRequiredForResult && (
                                                <span className="sr-only"> (obligatoire)</span>
                                            )}
                                        </label>
                                        <div className="relative">
                                            <textarea
                                                id="action-note"
                                                ref={noteRef}
                                                value={newActionNote}
                                                onChange={(e) => setNewActionNote(e.target.value)}
                                                placeholder={notePlaceholder}
                                                rows={3}
                                                maxLength={500}
                                                aria-required={textFieldRequiredForResult}
                                                aria-describedby="note-char-count"
                                                className={cn(
                                                    "w-full px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none transition-all",
                                                    docked
                                                        ? "rounded-lg border border-line bg-surface leading-relaxed text-ink placeholder:text-ink-4 focus:border-primary-400 focus:ring-4 focus:ring-primary-500/10"
                                                        : "border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400",
                                                )}
                                            />
                                        </div>
                                        {linkedAlloCall && (
                                            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 mt-2">
                                                <div className="w-7 h-7 rounded-lg bg-emerald-100 flex items-center justify-center flex-shrink-0">
                                                    <PhoneCall className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-xs font-semibold text-emerald-800">Appel Allo validé</span>
                                                        {linkedAlloCall.duration > 0 && (
                                                            <span className="text-[11px] text-emerald-600 bg-emerald-100 px-1.5 py-0.5 rounded-md font-medium">
                                                                {Math.floor(linkedAlloCall.duration / 60)}m{linkedAlloCall.duration % 60}s
                                                            </span>
                                                        )}
                                                        {linkedAlloCall.outcome && (
                                                            <span className="text-[11px] text-slate-500">{linkedAlloCall.outcome}</span>
                                                        )}
                                                    </div>
                                                    {linkedAlloCall.summary && (
                                                        <p className="text-xs text-emerald-700 mt-1 line-clamp-2">{linkedAlloCall.summary}</p>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setLinkedAlloCall(null)}
                                                    className="w-6 h-6 rounded flex items-center justify-center text-emerald-400 hover:text-emerald-700 transition-colors flex-shrink-0"
                                                    title="Retirer le lien"
                                                    aria-label="Retirer l'appel Allo sélectionné"
                                                >
                                                    <XCircle className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            </div>
                                        )}
                                        <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={handleSummarizeWithAi}
                                                disabled={
                                                    (!newActionNote.trim() &&
                                                        !linkedAlloCall?.summary?.trim() &&
                                                        !linkedAlloCall?.transcript?.length &&
                                                        !linkedAlloCall?.transcription?.trim()) ||
                                                    summarizeNoteMutation.isPending
                                                }
                                                aria-label="Résumer avec l'IA"
                                                title="Générer un résumé factuel et concis avec l'IA"
                                                className="flex items-center gap-1.5 text-xs font-semibold text-primary-600 hover:text-primary-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-400 rounded-lg px-2 py-1 hover:bg-primary-50 border border-transparent hover:border-primary-100"
                                            >
                                                {summarizeNoteMutation.isPending ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                                ) : (
                                                    <AiMark className="w-3.5 h-3.5" aria-hidden="true" />
                                                )}
                                                {summarizeNoteMutation.isPending ? "Résumé en cours…" : "Résumer avec l'IA"}
                                            </button>
                                            {/* Twilio links the call by itself: the Allo matcher is for Allo users only. */}
                                            {isCallCampaign && !softphoneEnabled && (
                                                <button
                                                    type="button"
                                                    onClick={openAlloDialog}
                                                    className={cn(
                                                        "flex items-center gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1 border transition-all",
                                                        linkedAlloCall
                                                            ? "text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100"
                                                            : "text-primary-600 bg-primary-50 border-primary-100 hover:bg-primary-100"
                                                    )}
                                                >
                                                    {linkedAlloCall ? (
                                                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                                    ) : (
                                                        <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                                                    )}
                                                    {linkedAlloCall ? "Appel validé" : "Valider l'appel (Allo)"}
                                                </button>
                                            )}
                                            <p
                                                id="note-char-count"
                                                className={cn("text-xs text-slate-400 ml-auto tabular-nums", docked && newActionNote.length < 400 && "sr-only")}
                                                aria-live="polite"
                                                aria-atomic="true"
                                            >
                                                {newActionNote.length}/500
                                            </p>
                                        </div>
                                    </div>
                                    )}

                                    {/* Ne plus contacter — shown only for statuses that are a real
                                        dead end, so the routine SKIPs stay a single click. */}
                                    {newActionResult !== "ENVOIE_MAIL" && statusIsFinal && (
                                        <ExclusionActionPanel
                                            state={exclusionPanel}
                                            onChange={setExclusionPanel}
                                            companyName={company?.name ?? null}
                                            contactName={
                                                contactId
                                                    ? [contact?.firstName, contact?.lastName]
                                                          .filter(Boolean)
                                                          .join(" ") || "Ce contact"
                                                    : null
                                            }
                                            statusLabel={selectedStatusDef?.label ?? newActionResult}
                                            disabled={addActionMutation.isPending}
                                        />
                                    )}

                                    {/* Submit — hidden when ENVOIE_MAIL (email panel has its own send).
                                        Docked: in the pane footer instead, always in reach. */}
                                    {newActionResult !== "ENVOIE_MAIL" && !docked && (
                                    <div
                                        className={cn(
                                            "flex flex-col sm:flex-row gap-2 pt-3 mt-1 border-t border-primary-100",
                                        )}
                                    >
                                        <Button
                                            type="button"
                                            variant="primary"
                                            onClick={() => handleAddAction(false)}
                                            disabled={!canSubmit}
                                            isLoading={addActionMutation.isPending}
                                            className={cn(
                                                "gap-2 shadow-sm transition-all duration-200",
                                                canSubmit && "hover:shadow-md",
                                                onValidateAndNext ? "flex-1" : "w-full"
                                            )}
                                        >
                                            <Check className="w-4 h-4" aria-hidden="true" />
                                            Enregistrer
                                        </Button>
                                        {onValidateAndNext && (
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                onClick={() => handleAddAction(true)}
                                                disabled={!canSubmit}
                                                isLoading={addActionMutation.isPending}
                                                className="gap-2 flex-1 shadow-sm"
                                            >
                                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                                Valider & suivant
                                            </Button>
                                        )}
                                    </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </section>

                    {docked && inPane("appel") && (
                        <div className="order-2 space-y-3">
                            {isEditingContact || isEditingCompany ? (
                                <>
                                    {callActions}
                                    {ficheSections}
                                </>
                            ) : (
                                <ProspectFiche
                                    callStrip={callActions}
                                    facts={ficheFacts}
                                    extras={ficheExtras}
                                    note={prospectOriginText}
                                    enrichment={
                                        showCompanyAiEnrichment && company ? (
                                            <CompanyAiEnrichment companyId={company.id} company={company} onApplied={handleGooglePhoneApplied} />
                                        ) : null
                                    }
                                    hasContact={!!contact}
                                    accountCount={company?.contacts?.length ?? 0}
                                    account={
                                        company && !wrongContact ? (
                                            <AccountMap company={company} contacts={company.contacts ?? []} selectedId={contactId} actions={actions} labels={statusLabels} onSelect={onContactSelect} />
                                        ) : null
                                    }
                                    onBadContact={contact ? () => handleBadContact() : undefined}
                                    onEditContact={contact ? startEditContact : undefined}
                                    onEditCompany={company ? startEditCompany : undefined}
                                    onBlacklist={!activeExclusion && company ? () => setExcludeDialogOpen(true) : undefined}
                                    onAddContact={!contact && company ? () => setShowAddContact(true) : undefined}
                                    onNewCompany={!contact && canAddProspect ? () => setShowNewProspect(true) : undefined}
                                />
                            )}
                        </div>
                    )}
                    {!docked && summary && <>{callActions}{ficheSections}</>}

                    {docked && script && (
                        <div className={cn(paneTab !== "script" && "hidden")}>
                            {typeof script === "function"
                                ? script({
                                      firstName: contact?.firstName ?? null,
                                      lastName: contact?.lastName ?? null,
                                      company: company?.name ?? null,
                                      me: session?.user?.name?.trim().split(/\s+/)[0] ?? null,
                                  })
                                : script}
                        </div>
                    )}
                    {/* SMS: mounted only while open (it polls for replies), full height under the tabs. */}
                    {docked && paneTab === "sms" && (
                        <SmsThread
                            contactId={contactId}
                            companyId={companyId}
                            campaignId={campaigns[0]?.id ?? null}
                            firstName={contact?.firstName ?? null}
                            // Cancels the pane body's padding: full height under the header (56 px) and the tabs (45 px).
                            className="-mx-5 -mb-12 -mt-5 h-[calc(100vh-101px)]"
                        />
                    )}
                </div>
            )}
            </div>

            {/* ── Modals ── */}
            {company && (
                <ContactDrawer
                    isOpen={showAddContact}
                    onClose={() => setShowAddContact(false)}
                    contact={null}
                    isCreating={true}
                    companies={[{ id: company.id, name: company.name }]}
                    isManager={true}
                    enableGooglePhoneLookup={enableGooglePhoneLookup}
                    onCreate={async (newContact) => {
                        setShowAddContact(false);
                        setActiveTab("contact");
                        // Adding a contact is not a call: refresh without bumping the action counter when the page allows it.
                        (onProspectAdded ?? onActionRecorded)?.();
                        queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
                        queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey((newContact as Contact).id) });
                        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
                    }}
                />
            )}

            {canAddProspect && prospectContext && (
                <NewProspectDialog
                    isOpen={showNewProspect}
                    onClose={() => setShowNewProspect(false)}
                    context={prospectContext}
                    fromCompanyId={companyId}
                    fromContactId={contactId}
                    onOpenCompany={onOpenCompany}
                    onSubmitted={(result) => {
                        if (result.outcome === "CREATED") {
                            (onProspectAdded ?? onActionRecorded)?.();
                            if (result.companyId === companyId) {
                                queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
                            }
                        }
                    }}
                />
            )}

            {canOpenBooking && (
                <BookingDrawer
                    isOpen={showBookingDrawer}
                    onClose={() => setShowBookingDrawer(false)}
                    bookingUrl={effectiveBookingUrl}
                    contactId={contactId ?? undefined}
                    companyId={companyId}
                    contactName={contact
                        ? `${contact.firstName || ""} ${contact.lastName || ""}`.trim() || "Contact"
                        : (company?.name ?? "Société")}
                    contactInfo={
                        contact
                            ? {
                                  firstName: contact.firstName ?? null,
                                  lastName: contact.lastName ?? null,
                                  email: contact.email ?? null,
                                  phone: contact.phone ?? null,
                                  title: contact.title ?? null,
                                  companyName: company?.name ?? null,
                                  companyEmail: company?.email ?? null,
                                  companyPhone: company?.phone ?? null,
                              }
                            : undefined
                    }
                    rdvDate={rdvDate || undefined}
                    meetingType={meetingType || undefined}
                    meetingCategory={meetingCat || undefined}
                    meetingAddress={meetingType === "PHYSIQUE" ? meetingAddress : undefined}
                    meetingJoinUrl={meetingType === "VISIO" ? meetingJoinUrl : undefined}
                    meetingPhone={meetingType === "TELEPHONIQUE" ? (meetingPhone || contact?.phone || company?.phone || undefined) : undefined}
                    onRdvDateChange={setRdvDate}
                    onMeetingTypeChange={setMeetingType}
                    onMeetingCategoryChange={setMeetingCat}
                    onMeetingAddressChange={setMeetingAddress}
                    onMeetingJoinUrlChange={setMeetingJoinUrl}
                    onMeetingPhoneChange={setMeetingPhone}
                    interlocuteurs={effectiveInterlocuteurs}
                    preferredInterlocuteurId={effectivePreferredInterlocuteurId}
                    preferredInterlocuteurIds={effectivePreferredInterlocuteurIds}
                    note={newActionNote}
                    telephonyCallId={telephonyCallId}
                    onBookingSuccess={(result) => {
                        // A hand-picked Allo call follows the RDV like any other qualification.
                        if (result.actionId && !result.rebookedAbsent && !result.callLinked) {
                            void attachPickedAlloCall(result.actionId);
                        }
                        setLinkedAlloCall(null);
                        setShowBookingDrawer(false);
                        setNewActionResult("");
                        setNewActionNote("");
                        setExclusionPanel(EMPTY_EXCLUSION_PANEL);
                        setRdvDate("");
                        setMeetingType("");
                        setMeetingCat("");
                        setMeetingJoinUrl("");
                        setMeetingAddress("");
                        setMeetingPhone("");
                        onActionRecorded?.();
                        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
                        queryClient.invalidateQueries({ queryKey: ABSENT_RDV_ALERT_QUERY_KEY });
                    }}
                />
            )}

            <AlloCallPickerModal
                isOpen={alloDialogOpen}
                onClose={() => setAlloDialogOpen(false)}
                loading={alloDialogLoading}
                calls={alloDialogCalls as unknown[]}
                filterPhone={alloDialogFilterPhone}
                alloLineCount={alloDialogAlloLineCount}
                selectedId={alloDialogSelectedId}
                onSelectId={setAlloDialogSelectedId}
                onConfirm={confirmAlloCall}
            />

            <Modal
                isOpen={!!deleteConfirmActionId}
                onClose={() => setDeleteConfirmActionId(null)}
                title="Supprimer cette action ?"
                size="sm"
            >
                <p className="text-sm text-slate-600">
                    Cette entrée de l&apos;historique sera définitivement supprimée. Cette action est irréversible.
                </p>
                <div className="flex justify-end gap-2 pt-4 mt-4 border-t border-slate-100">
                    <Button variant="ghost" onClick={() => setDeleteConfirmActionId(null)} disabled={deleteActionMutation.isPending}>
                        Annuler
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={() => deleteConfirmActionId && deleteActionMutation.mutate(deleteConfirmActionId)}
                        disabled={deleteActionMutation.isPending}
                        className="gap-2 bg-red-600 hover:bg-red-700 text-white"
                    >
                        {deleteActionMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        Supprimer
                    </Button>
                </div>
            </Modal>

            {excludeDialogOpen && company && (
                <ExcludeDialog
                    isOpen={excludeDialogOpen}
                    onClose={() => setExcludeDialogOpen(false)}
                    onConfirm={(payload) => excludeMutation.mutate(payload)}
                    companyName={company.name}
                    contactName={contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") || null : null}
                    defaultTarget={contactId ? "CONTACT" : "COMPANY"}
                    allowTargetChoice={!!contactId}
                    availableScopes={isManager ? ["CLIENT", "MISSION", "GLOBAL"] : ["CLIENT", "MISSION"]}
                    defaultScope="CLIENT"
                    isSubmitting={excludeMutation.isPending}
                />
            )}

        </Drawer>
    );
}

export default UnifiedActionDrawer;
