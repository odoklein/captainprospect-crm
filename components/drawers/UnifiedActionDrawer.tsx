"use client";

import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACTIONS_HISTORY_LIMIT, fetchPaneActions, fetchPaneCompany, fetchPaneContact } from "@/lib/sdr-queue/prospect-prefetch";
import { Drawer, Button, Badge, Select, useToast, TextSkeleton, ListSkeleton, Modal, LoadError } from "@/components/ui";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
import { useCompanyOwnership } from "@/components/drawers/useCompanyOwnership";
import { RedirectPanel, type RedirectChoice } from "@/components/drawers/RedirectPanel";
import { REDIRECT_RESULT } from "@/lib/ownership/status";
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
    ChevronLeft,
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
    Ban,
    Check,
    Info,
    Video,
    UserX,
    XCircle,
    ScrollText,
    MessageSquareText,
    IdCard,
} from "@/components/icons";
import { AiMark } from "@/components/ui/AiMark";
import { FOCUS_RING } from "@/components/ui/recipes";
import { AlloCallPickerModal } from "@/components/sdr/AlloCallPickerModal";
import { BookingDrawer } from "@/components/sdr/BookingDrawer";
import { AbsentRdvAlert, ABSENT_RDV_ALERT_QUERY_KEY } from "@/components/sdr/AbsentRdvAlert";
import { ContactDrawer } from "./ContactDrawer";
import { NoteField, useNoteDraft } from "./NoteField";
import { NewProspectDialog, type ProspectSubmissionContext } from "@/components/prospect-submissions/NewProspectDialog";
import { PROSPECT_SOURCE_LABELS, type ProspectOrigin } from "@/lib/prospect-submissions/types";
import { CompanyAiEnrichment } from "@/components/enrichment/CompanyAiEnrichment";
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
import {
    sdrUnifiedDrawerCompanyKey,
    sdrUnifiedDrawerContactKey,
    sdrUnifiedDrawerActionsKey,
    sdrUnifiedDrawerCampaignsKey,
    sdrUnifiedDrawerStatusConfigKey,
    sdrClientBookingKey,
} from "@/lib/query-keys";
import { trackLeadView, trackActionLogged, trackEmailSent } from "@/lib/openreplay/events";
import { openReplayTracker } from "@/lib/openreplay/tracker";
import { ProspectIdentity } from "@/components/sdr/workspace/ProspectIdentity";
import { AccountMap } from "@/components/sdr/workspace/AccountMap";
import { callbackCodesForUi } from "@/lib/callbacks/codes";
import { CALL_STATUSES, callStatus, canonicalStatus, statusColor, WRONG_PERSON_CODE } from "@/lib/statuses/catalog";
import { ActivityTimeline, actionsToEvents } from "@/components/sdr/workspace/ActivityTimeline";
import { companyHeadcountText, companyRevenueText } from "@/lib/sdr-queue/company-facets";
import { isCallActive, useSoftphone } from "@/components/telephony/softphone-context";
import { SmsThread } from "@/components/messaging/SmsThread";
import { NoteReasons } from "./NoteReasons";
import { BarragePanel } from "./BarragePanel";
import { ResultPicker, resultIcon } from "./ResultPicker";
import { ProspectCallStrip } from "./ProspectCallStrip";
import { ProspectFiche, HistoryFold, phoneFact, type FicheFact } from "./ProspectFiche";
import { PaneTabs, paneTabId, paneTabPanelId } from "./PaneTabs";
import { SegmentedControl } from "@/components/ui";
import { CallbackQuickPick, UndoStrip, UNDO_SECONDS, describeWhen } from "./CallFlowBits";
import { EmailComposer, emailDraftHasText, type EmailDraft, type EmailSent } from "./EmailComposer";
import type { ScriptVars } from "@/lib/sdr-queue/script-fill";
import { labelPhones, phoneKeyOf, standardHint, type LabelledPhone } from "@/lib/sdr-queue/phone-labels";
import { Kbd } from "@/components/ui/Kbd";
import { readAdditionalPhones } from "@/lib/phones/additional";
import { ContactHistory, contactHistoryKey, patchContact } from "./ContactQuickEdit";
import { ProspectPaneHeader, patchCompany } from "./ProspectPaneHeader";
import { CompanyFields } from "./CompanyFields";
import { companyExtra, companyExtraKeys } from "@/lib/companies/extra-fields";
import { relativeDay } from "./ProspectFiche";

// ============================================
// DRAFTS PER PROSPECT
// What the SDR typed for a prospect (result, note, callback, email…) stays with
// that prospect: moving to the next one, closing the pane or switching tab never
// carries it over to someone else nor loses it. The pane keeps the prospect on
// screen in its state; the others wait here until they come back. A successful
// save clears the prospect's call draft.
// ============================================

type MeetingTypeValue = "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | "";
type MeetingCatValue = "EXPLORATOIRE" | "BESOIN" | "";

interface ProspectDraft {
    result: string;
    note: string;
    callbackDate: string;
    emailChoice: "send" | "classify";
    exclusion: ExclusionPanelState;
    linkedAlloCall: AlloCallItem | null;
    redirect: RedirectChoice | null;
    rdv: { date: string; type: MeetingTypeValue; cat: MeetingCatValue; joinUrl: string; address: string; phone: string };
    /** The « Messages » tab composer. */
    emailTab: EmailDraft | null;
    /** The composer shown under « Envoi mail ». */
    emailResult: EmailDraft | null;
}

const PROSPECT_DRAFTS = new Map<string, ProspectDraft>();
const draftKeyOf = (companyId: string, contactId: string | null) => `${companyId}:${contactId ?? ""}`;

/** Something the SDR typed or picked for the call itself. */
function hasCallInput(d: ProspectDraft): boolean {
    return !!(
        d.result ||
        d.note.trim() ||
        d.callbackDate ||
        d.linkedAlloCall ||
        d.redirect ||
        d.exclusion.reason.trim() ||
        d.rdv.date ||
        d.rdv.address.trim() ||
        d.rdv.joinUrl.trim()
    );
}

function storeDraft(key: string, d: ProspectDraft) {
    if (hasCallInput(d) || emailDraftHasText(d.emailTab) || emailDraftHasText(d.emailResult)) PROSPECT_DRAFTS.set(key, d);
    else PROSPECT_DRAFTS.delete(key);
}

/** After a save: the call fields go, an email still being written stays. */
function clearCallDraft(key: string) {
    const d = PROSPECT_DRAFTS.get(key);
    if (!d) return;
    storeDraft(key, { ...emptyDraft(), emailTab: d.emailTab });
}

function emptyDraft(): ProspectDraft {
    return {
        result: "",
        note: "",
        callbackDate: "",
        emailChoice: "send",
        exclusion: EMPTY_EXCLUSION_PANEL,
        linkedAlloCall: null,
        redirect: null,
        rdv: { date: "", type: "", cat: "", joinUrl: "", address: "", phone: "" },
        emailTab: null,
        emailResult: null,
    };
}

// ============================================
// SAVE ERRORS — what failed and what to do, never « Failed to fetch ».
// ============================================

const NOTE_MAX = 500;
const OFFLINE_MESSAGE = "Pas de connexion. Votre note est gardée, réessayez dans un instant.";
const SERVER_MESSAGE = "L'enregistrement a échoué. Réessayez, ou prévenez votre manager si cela continue.";

/** The server sometimes answers in English (« Contact not found »): the SDR reads French. */
function frenchServerError(message: string | null | undefined, fallback = SERVER_MESSAGE): string {
    const m = (message ?? "").trim();
    if (!m) return fallback;
    if (/not found|introuvable/i.test(m)) return "Cette fiche n'existe plus : elle a peut-être été supprimée ou fusionnée. Rechargez la file.";
    if (/unauthori[sz]ed|forbidden|not allowed|permission/i.test(m)) return "Vous n'avez pas accès à cette fiche. Prévenez votre manager.";
    if (/validation|invalid/i.test(m)) return "Le serveur a refusé ces données. Vérifiez le formulaire, puis réessayez.";
    if (/failed to fetch|network|load failed/i.test(m)) return OFFLINE_MESSAGE;
    // No French letter and English words: a technical message, not one for the SDR.
    if (!/[à-ÿ]/i.test(m) && /\b(the|is|not|failed|error|cannot|unable|required|unexpected|internal)\b/i.test(m)) return fallback;
    return m;
}

type SaveErrorKind = "offline" | "server" | "refused" | "invalid";

/** Who the failed save was for, so its message lands on the right prospect. */
interface SaveContext {
    key: string;
    contactId: string | null;
    companyId: string;
    name: string;
    result: string;
    andNext: boolean;
}

class SaveError extends Error {
    kind: SaveErrorKind;
    ctx: SaveContext;
    constructor(message: string, kind: SaveErrorKind, ctx: SaveContext) {
        super(message);
        this.kind = kind;
        this.ctx = ctx;
    }
}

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
    /** Its « contact principal »: set in the mission, else the first contact. */
    principalContactId?: string | null;
    list?: { name: string } | null;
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
    /** Note already typed on the screen that opens the drawer. */
    initialNote?: string;
    onActionRecorded?: () => void;
    /** A contact/company was added from the drawer: refresh the queue without counting an action. */
    onProspectAdded?: () => void;
    /** Open another company's sheet (e.g. the existing row a duplicate check points to). */
    onOpenCompany?: (companyId: string, contactId?: string | null) => void;
    /** « Annuler » after an instant result: bring that prospect back in the pane. */
    onReopen?: (companyId: string, contactId: string | null) => void;
    /** Docked in the calling screen: position in the queue and previous / next. */
    queueNav?: { index: number; total: number; onPrev?: () => void; onNext?: () => void } | null;
    onValidateAndNext?: () => void;
    onContactSelect?: (contactId: string) => void;
    onBookingDialogOpenChange?: (isOpen: boolean) => void;
    /** When the Allo call-picker modal opens, parent can hide overlapping UI. */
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
    /**
     * The campaign of the queue row (its list's campaign). Results are logged on it, like the
     * script shows it; without it (or when it is not active), the mission's first campaign.
     */
    campaignId?: string | null;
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

const MIN_NOTE_LENGTH_FOR_AI_RESUME = 5;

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
    initialNote,
    onActionRecorded,
    onProspectAdded,
    onOpenCompany,
    onReopen,
    queueNav,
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
    campaignId: rowCampaignId = null,
}: UnifiedActionDrawerProps) {
    const { success, error: showError, info: showInfo, warning: showWarning } = useToast();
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
    // First load only (isLoading): a background refetch keeps the pane, its focus, scroll and inputs.
    const { data: company = null, isLoading: companyLoading } = useQuery({
        queryKey: sdrUnifiedDrawerCompanyKey(isOpen && companyId ? companyId : null),
        // Same loader as the queue's preloading (lib/sdr-queue/prospect-prefetch).
        queryFn: () => fetchPaneCompany<Company>(companyId!),
        enabled: isOpen && !!companyId,
        staleTime: 30_000,
    });

    // React Query: contact
    const { data: contact = null, isLoading: contactLoading } = useQuery({
        queryKey: sdrUnifiedDrawerContactKey(isOpen && contactId ? contactId : null),
        queryFn: () => fetchPaneContact<Contact>(contactId!),
        enabled: isOpen && !!contactId,
        staleTime: 30_000,
    });

    const loading = companyLoading || contactLoading;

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
    const {
        data: actions = [],
        isLoading: actionsLoading,
    } = useQuery<ActionItem[]>({
        queryKey: actionsQueryKey,
        queryFn: () => fetchPaneActions<ActionItem>(contactId, companyId),
        enabled: isOpen && !!(contactId || companyId),
        staleTime: 10_000,
    });

    const refetchActions = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
    }, [queryClient, actionsQueryKey]);

    const companyAdditionalPhones = useMemo(
        () => readAdditionalPhones(company?.customData?.additionalPhones),
        [company?.customData],
    );

    const handleGooglePhoneApplied = useCallback(() => {
        queryClient.invalidateQueries({
            queryKey: sdrUnifiedDrawerCompanyKey(companyId),
        });
    }, [companyId, queryClient]);

    // The AI panel supersedes the phone-only Google block: one place to complete the sheet.
    const showCompanyAiEnrichment = enableCompanyAiEnrichment ?? enableGooglePhoneLookup;

    // React Query: campaigns. A failed request throws (shown as « Impossible de charger… »
    // with Réessayer); only a real empty answer reads « Aucune campagne ».
    const {
        data: campaigns = [],
        isLoading: campaignsLoading,
        isError: campaignsFailed,
        isFetching: campaignsFetching,
        refetch: refetchCampaigns,
    } = useQuery<Array<{ id: string; name: string; mission?: { channel: string } }>>({
        queryKey: sdrUnifiedDrawerCampaignsKey(isOpen && missionId ? missionId : null),
        queryFn: async () => {
            const r = await fetch(`/api/campaigns?missionId=${missionId}&isActive=true&limit=50`);
            const j = await r.json().catch(() => null);
            if (!r.ok || !j?.success) throw new Error(j?.error || `HTTP ${r.status}`);
            return Array.isArray(j.data) ? j.data : [];
        },
        enabled: isOpen && !!missionId,
        staleTime: 60_000,
    });

    // The row's campaign when the page gives it and it is active, else the mission's first.
    const activeCampaign = useMemo(
        () => (rowCampaignId ? campaigns.find((c) => c.id === rowCampaignId) : undefined) ?? campaigns[0] ?? null,
        [campaigns, rowCampaignId],
    );

    const isCallCampaign = activeCampaign?.mission?.channel === "CALL";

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

    // Action form. The prospect's own draft, when the SDR comes back to it (see PROSPECT_DRAFTS).
    const prospectKey = draftKeyOf(companyId, contactId);
    const [openingDraft] = useState(() => PROSPECT_DRAFTS.get(prospectKey) ?? null);
    const [newActionResult, setNewActionResult] = useState<string>(openingDraft?.result || initialResult || "");
    /** « Envoi mail »: write and send it now, or only classify the call (the email goes later). */
    const [emailChoice, setEmailChoice] = useState<"send" | "classify">(openingDraft?.emailChoice ?? "send");
    useEffect(() => {
        // A result preselected by the page (« RDV pris » from a callback) never replaces one already picked.
        if (isOpen && initialResult) setNewActionResult((current) => current || initialResult);
    }, [isOpen, initialResult]);
    const [newActionNote, replaceNote, noteDraft] = useNoteDraft(openingDraft?.note || initialNote || "");
    /** Every note set from outside the field (reasons, AI, restore) is held to the server's 500. */
    const setNewActionNote = useCallback((next: string) => replaceNote(next.slice(0, NOTE_MAX)), [replaceNote]);
    const [newCallbackDateValue, setNewCallbackDateValue] = useState(openingDraft?.callbackDate ?? "");
    const noteRef = useRef<HTMLTextAreaElement>(null);
    /** « Orienté vers un autre interlocuteur »: who, before saving. */
    const [redirectChoice, setRedirectChoice] = useState<RedirectChoice | null>(openingDraft?.redirect ?? null);
    // Another result picked: the « Orienté » target no longer applies (a restored draft keeps it).
    const [redirectFor, setRedirectFor] = useState(newActionResult);
    if (redirectFor !== newActionResult) {
        setRedirectFor(newActionResult);
        if (redirectChoice) setRedirectChoice(null);
    }
    /** Emails being written: the « Messages » tab, and the one under « Envoi mail ». */
    const [emailTabDraft, setEmailTabDraft] = useState<EmailDraft | null>(openingDraft?.emailTab ?? null);
    const [emailResultDraft, setEmailResultDraft] = useState<EmailDraft | null>(openingDraft?.emailResult ?? null);

    // "Ne plus contacter" carried by the same submit as the action itself.
    const [exclusionPanel, setExclusionPanel] = useState<ExclusionPanelState>(openingDraft?.exclusion ?? EMPTY_EXCLUSION_PANEL);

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
    const [linkedAlloCall, setLinkedAlloCall] = useState<AlloCallItem | null>(openingDraft?.linkedAlloCall ?? null);
    const linkedAlloCallRef = useRef<AlloCallItem | null>(null);
    useEffect(() => {
        linkedAlloCallRef.current = linkedAlloCall;
    }, [linkedAlloCall]);

    const [showBookingDrawer, setShowBookingDrawer] = useState(false);
    const [rdvDate, setRdvDate] = useState(openingDraft?.rdv.date ?? "");
    const [meetingType, setMeetingType] = useState<MeetingTypeValue>(openingDraft?.rdv.type ?? "");
    const [meetingCat, setMeetingCat] = useState<MeetingCatValue>(openingDraft?.rdv.cat ?? "");
    const [meetingJoinUrl, setMeetingJoinUrl] = useState(openingDraft?.rdv.joinUrl ?? "");
    const [meetingAddress, setMeetingAddress] = useState(openingDraft?.rdv.address ?? "");
    const [meetingPhone, setMeetingPhone] = useState(openingDraft?.rdv.phone ?? "");
    /** « Valider et suivant » opened the booking: once the RDV is saved, the pane moves on like a save does. */
    const bookingAndNextRef = useRef(false);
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
    /** « Barrage » or « Mauvais interlocuteur »: the right contact is typed but not added yet: saving now would lose it. */
    const [rightContactPending, setRightContactPending] = useState(false);

    // Inline editing
    const [isEditingContact, setIsEditingContact] = useState(false);
    const [isEditingCompany, setIsEditingCompany] = useState(false);
    const [editContactData, setEditContactData] = useState<Partial<Contact>>({});
    const [editCompanyData, setEditCompanyData] = useState<Partial<Company>>({});

    /** A save that did not go through, on this prospect: said in the pane with « Réessayer ». */
    const [saveError, setSaveError] = useState<{ title: string; message: string; retry: boolean; andNext: boolean } | null>(null);
    /** The note before the AI summary replaced it, for « Revenir à ma note ». */
    const [aiUndo, setAiUndo] = useState<{ note: string; cut: boolean } | null>(null);
    /** Read out by screen readers after a save (the toast may be gone by then). */
    const [saveAnnounce, setSaveAnnounce] = useState("");
    /** Set while a save is in flight, synchronously: a fast double « 1 » never logs twice. */
    const savingRef = useRef(false);
    /** When this prospect came on screen: a key pressed right after the move is dropped. */
    const shownAtRef = useRef(0);
    /** After « Valider et suivant », focus goes to the pane (not the next prospect's note). */
    const focusPaneOnNextRef = useRef(false);
    /** The result was restored with the draft: do not jump into the note. */
    const restoredRef = useRef(false);

    // ── Moving to another prospect ─────────────────────────────────────────────
    // The outgoing prospect's input is stored under its key; the incoming one gets its own
    // draft back, or an empty form. Done during render (like the tab reset below), so no
    // frame ever shows A's note on B, and no edit form for A can be saved onto B.
    const draftNow = (): ProspectDraft => ({
        result: newActionResult,
        note: noteDraft.live.current,
        callbackDate: newCallbackDateValue,
        emailChoice,
        exclusion: exclusionPanel,
        linkedAlloCall,
        redirect: redirectChoice,
        rdv: { date: rdvDate, type: meetingType, cat: meetingCat, joinUrl: meetingJoinUrl, address: meetingAddress, phone: meetingPhone },
        emailTab: emailTabDraft,
        emailResult: emailResultDraft,
    });
    const [shownKey, setShownKey] = useState(prospectKey);
    const [shownOpen, setShownOpen] = useState(isOpen);
    // Closing keeps the draft (some pages keep the pane mounted while closed); opening or
    // moving on loads the prospect's own.
    if (shownKey !== prospectKey || shownOpen !== isOpen) {
        if (shownOpen) storeDraft(shownKey, draftNow());
        setShownKey(prospectKey);
        setShownOpen(isOpen);
    }
    if ((shownKey !== prospectKey || shownOpen !== isOpen) && isOpen) {
        const d = PROSPECT_DRAFTS.get(prospectKey) ?? emptyDraft();
        restoredRef.current = !!d.result;
        setNewActionResult(d.result || initialResult || "");
        setNewActionNote(d.note || initialNote || "");
        setNewCallbackDateValue(d.callbackDate);
        setEmailChoice(d.emailChoice);
        setExclusionPanel(d.exclusion);
        setLinkedAlloCall(d.linkedAlloCall);
        setRedirectChoice(d.redirect);
        setRedirectFor(d.result || initialResult || "");
        setRdvDate(d.rdv.date);
        setMeetingType(d.rdv.type);
        setMeetingCat(d.rdv.cat);
        setMeetingJoinUrl(d.rdv.joinUrl);
        setMeetingAddress(d.rdv.address);
        setMeetingPhone(d.rdv.phone);
        setEmailTabDraft(d.emailTab);
        setEmailResultDraft(d.emailResult);
        setIsEditingContact(false);
        setIsEditingCompany(false);
        setEditContactData({});
        setEditCompanyData({});
        setEditingActionId(null);
        setDeleteConfirmActionId(null);
        setExpandedCompanyContactId(null);
        setSaveError(null);
        setAiUndo(null);
    }
    // Closing the pane often unmounts it: what was typed waits for this prospect's return.
    const latestDraftRef = useRef<{ key: string; open: boolean; draft: () => ProspectDraft }>({ key: shownKey, open: shownOpen, draft: draftNow });
    latestDraftRef.current = { key: shownKey, open: shownOpen, draft: draftNow };
    useEffect(
        () => () => {
            const { key, open, draft } = latestDraftRef.current;
            if (open) storeDraft(key, draft());
        },
        [],
    );
    const prospectKeyRef = useRef(prospectKey);
    prospectKeyRef.current = prospectKey;
    const paneRootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        shownAtRef.current = Date.now();
        if (!focusPaneOnNextRef.current) return;
        focusPaneOnNextRef.current = false;
        // The new prospect is announced by the pane's name; keys go to the pane, not a field.
        paneRootRef.current?.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    }, [prospectKey]);

    // Auto-focus note textarea when result requiring note is selected
    useEffect(() => {
        if (restoredRef.current) {
            restoredRef.current = false;
            return;
        }
        if (newActionResult && getRequiresNote(newActionResult)) {
            setTimeout(() => noteRef.current?.focus(), 50);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newActionResult]);

    useEffect(() => {
        setRightContactPending(false);
    }, [newActionResult, contactId, companyId]);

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
            // The linked Allo call stays in the prospect's draft (PROSPECT_DRAFTS).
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
                campaignId: activeCampaign?.id,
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

    // « Mauvais interlocuteur » in one click from the fiche (this contact or a colleague).
    // Same rule as the picker: BAD_CONTACT for a person, BARRAGE_STANDARD when no one is on
    // screen. « Annuler » stays a few seconds; a double click never logs twice.
    const badContactBusyRef = useRef(false);
    const handleBadContact = async (targetContactId?: string) => {
        if (badContactBusyRef.current || savingRef.current) return;
        const title = "Mauvais interlocuteur non enregistré";
        const campaignId = activeCampaign?.id;
        if (!campaignId) {
            showError(
                title,
                campaignsFailed
                    ? "Les campagnes de la mission n'ont pas pu être chargées. Cliquez sur Réessayer dans le volet Appel."
                    : "Aucune campagne active sur cette mission : prévenez votre manager.",
            );
            return;
        }
        if (callBlockedReason) {
            showError(title, callBlockedReason);
            return;
        }
        const target = targetContactId || contactId || null;
        const own = !targetContactId || targetContactId === contactId;
        const result = target ? WRONG_PERSON_CODE : "BARRAGE_STANDARD";
        const colleague = !own ? company?.contacts?.find((c) => c.id === target) : undefined;
        const name = colleague
            ? `${colleague.firstName ?? ""} ${colleague.lastName ?? ""}`.trim() || "Ce contact"
            : contact
              ? displayName
              : company?.name ?? "Ce prospect";
        badContactBusyRef.current = true;
        try {
            const channel = (activeCampaign?.mission?.channel ?? "CALL") as "CALL" | "EMAIL" | "LINKEDIN";
            let res: Response;
            try {
                res = await fetch("/api/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contactId: target ?? undefined,
                        companyId: target ? undefined : companyId,
                        ...(telephonyCallId && own ? { telephonyCallId } : {}),
                        campaignId,
                        channel,
                        result,
                        ...(ownership.view?.version ? { companyVersion: ownership.view.version } : {}),
                    }),
                });
            } catch {
                showError(title, "Pas de connexion. Réessayez dans un instant.");
                return;
            }
            const json = await res.json().catch(() => null);
            if (!json?.success) {
                if (json?.ownership) ownership.absorb(json.ownership, json.error ?? null);
                showError(title, frenchServerError(json?.error));
                return;
            }
            const label = result === WRONG_PERSON_CODE ? "Mauvais interlocuteur" : statusLabels[result] ?? "Barrage";
            const actionId = json.data?.id as string | undefined;
            if (actionId) {
                setUndo({ actionId, label, name, companyId, contactId: target, reopen: own });
            } else {
                success(label, `Enregistré pour ${name}.`);
            }
            setSaveAnnounce(`${label} enregistré pour ${name}.`);
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            onActionRecorded?.();
            if (own && onValidateAndNext) {
                clearCallDraft(prospectKey);
                focusPaneOnNextRef.current = true;
                onValidateAndNext();
            }
        } finally {
            badContactBusyRef.current = false;
        }
    };

    // « Envoi mail » picked with « Envoyer maintenant »: the email composer replaces the note and
    // the save button. « Classer seulement » keeps the note and the usual save.
    const isEmailMode = newActionResult === "ENVOIE_MAIL" && emailChoice === "send";

    // ── Derived state ──────────────────────────────────────────────────────────

    const getRequiresNote = useCallback(
        (code: string) => callStatus(code)?.requiresNote ?? false,
        []
    );

    const statusOptions = useMemo(
        () =>
            statusConfig?.statuses?.length
                ? statusConfig.statuses.map((s) => ({ value: s.code, label: s.label }))
                : CALL_STATUSES.map((s) => ({ value: s.code as string, label: s.label })),
        [statusConfig]
    );
    /** LinkedIn missions have three more results. */
    const extraResults = useMemo(() => statusOptions.filter((o) => !callStatus(o.value)), [statusOptions]);

    const statusLabels = ACTION_RESULT_LABELS;

    const callbackResultCodes = useMemo(() => {
        // Same rule as the server (lib/callbacks/codes.ts): flagged triggersCallback,
        // or a default callback code. No name guessing ("NE PAS RAPPELER" is not one).
        return callbackCodesForUi(statusConfig?.statuses ?? []);
    }, [statusConfig]);

    const isCallbackResult = useCallback(
        (code: string | null | undefined) => !!code && callbackResultCodes.has(code),
        [callbackResultCodes]
    );

    const { dial: softphoneDial, call: softphoneCall, hangup: softphoneHangup, enabled: softphoneEnabled } = useSoftphone();

    // Docked pane tabs. A new prospect opens on « Appel »; a call to this
    // prospect brings up the script while talking, and the result once it ends.
    const [paneTab, setPaneTab] = useState<"appel" | "script" | "messages" | "fiche">("appel");
    // « Messages »: email and SMS side by side, one switch.
    const [messageKind, setMessageKind] = useState<"email" | "sms">("email");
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
        // Never pulled away from an email being written (it is kept anyway, see the drafts).
        const writing = paneTab === "messages" && messageKind === "email" && emailDraftHasText(emailTabDraft);
        if (!writing) {
            if (callHere === "live" && script) setPaneTab("script");
            else if (callHere === "ended") setPaneTab("appel");
        }
    }
    /** Shown in the current tab (always true for the classic drawer). */
    const inPane = (tab: "appel" | "script" | "messages" | "fiche") => !docked || paneTab === tab;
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

    // Addresses the composer may write to: the contact's own, or — on a company
    // without contact — those of its people.
    const composerEmails = useMemo(() => {
        const companyEmail = companyExtra(company?.customData, "email");
        const list = contact
            ? [contact.email, ...(contact.additionalEmails ?? []), companyEmail]
            : [companyEmail, ...(company?.contacts ?? []).map((c) => c.email)];
        return Array.from(new Set(list.filter((e): e is string => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim())).map((e) => e.trim())));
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
            return entryCompany.list?.name ? `Autre liste : ${entryCompany.list.name}` : "Autre liste";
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
            if (!json.success) throw new Error(frenchServerError(json.error, "L'exclusion n'a pas été enregistrée. Réessayez, ou prévenez votre manager si cela continue."));
            return json.data as { label?: string; appliedContacts?: number; appliedCompanies?: number };
        },
        onSuccess: (rule) => {
            success("Ne plus appeler", `${rule?.label ?? "Exclusion enregistrée"}. Retiré de la file d'appel.`);
            setExcludeDialogOpen(false);
            if (companyId) queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
            if (contactId) queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
            onActionRecorded?.();
        },
        onError: (err: Error) =>
            showError("Exclusion non enregistrée", err instanceof TypeError ? "Pas de connexion. Réessayez dans un instant." : err.message),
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
            case "REFUS": return "Choisissez une raison ou écrivez-la";
            case "HORS_CIBLE": return "Choisissez une raison ou écrivez-la";
            case "MEETING_BOOKED": return "Détails du rendez-vous planifié...";
            case "ENVOIE_MAIL": return "Ce qu'il faut envoyer, et à quelle adresse...";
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
                    channel: newActionResult === "ENVOIE_MAIL" ? "EMAIL" : (activeCampaign?.mission?.channel ?? "CALL"),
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
        // The summary replaces the note, capped at 500; « Revenir à ma note » brings the SDR's text back.
        onSuccess: (summaryText) => {
            setAiUndo({ note: noteDraft.live.current, cut: summaryText.length > NOTE_MAX });
            setNewActionNote(summaryText);
        },
        onError: (err: Error) =>
            showError(
                "Résumé IA indisponible",
                err.message && err.message !== "Failed to fetch"
                    ? frenchServerError(err.message, "L'IA n'a pas répondu. Votre note est gardée, réessayez dans un instant.")
                    : "Pas de connexion. Votre note est gardée, réessayez dans un instant.",
            ),
    });

    const handleSummarizeWithAi = () => {
        const trimmed = noteDraft.live.current.trim();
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

    // ── Email sent from the composer (Email tab, or « Envoie mail ») ─────────
    // The email has left; note it on the prospect as « Mail envoyé ».
    const recordEmailSent = async ({ subject, to, andNext, scheduledFor }: EmailSent, from: "tab" | "result") => {
        // This render's prospect: the composer may report after the SDR moved on.
        const key = prospectKey;
        const when = scheduledFor
            ? new Date(scheduledFor).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
            : null;
        const campaignId = activeCampaign?.id;
        const logged = campaignId
            ? await fetch("/api/actions", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                      contactId: contactId || undefined,
                      companyId: contactId ? undefined : companyId,
                      campaignId,
                      channel: "EMAIL",
                      result: "MAIL_ENVOYE",
                      note: when
                          ? `Email programmé pour ${when}${subject ? ` : ${subject}` : ""}`
                          : subject
                            ? `Email envoyé : ${subject}`
                            : "Email envoyé",
                  }),
              })
                  .then((r) => r.json())
                  .then((j) => !!j?.success)
                  .catch(() => false)
            : false;
        trackEmailSent({ leadId: contactId || companyId, recipientEmail: to });
        if (!logged) {
            showWarning(
                when ? "Email programmé, absent de l'historique" : "Email envoyé, absent de l'historique",
                "L'email est bien parti, mais il n'apparaît pas dans l'historique du prospect. Ajoutez une note « Mail envoyé » pour le garder.",
            );
        } else if (when) success("Email programmé", `Il partira ${when} à ${to}.`);
        else success("Email envoyé", `Envoyé à ${to}.`);
        const d = PROSPECT_DRAFTS.get(key);
        if (d) storeDraft(key, { ...d, [from === "tab" ? "emailTab" : "emailResult"]: null });
        onActionRecorded?.();
        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
        queryClient.invalidateQueries({ queryKey: ["sdr", "emails", "to-send"] });
        if (prospectKeyRef.current !== key) return;
        if (from === "tab") setEmailTabDraft(null);
        else setEmailResultDraft(null);
        setNewActionResult("");
        if (andNext && onValidateAndNext) {
            focusPaneOnNextRef.current = true;
            onValidateAndNext();
        } else if (docked) setPaneTab("appel");
    };

    /**
     * The Allo call the SDR picked by hand («  Lier un appel Allo ») goes onto the action
     * it qualifies — a plain action or an RDV booked through the calendar drawer.
     */
    const attachPickedAlloCall = async (actionId: string, picked?: AlloCallItem | null) => {
        const callToLink = picked === undefined ? linkedAlloCallRef.current : picked;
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
            const enrichJson = await enrichRes.json().catch(() => null);
            if (!enrichJson?.success) {
                showWarning(
                    "Appel Allo non rattaché",
                    "Le résultat est bien enregistré. Seul l'appel Allo (audio, résumé) n'a pas pu y être rattaché : liez-le depuis l'historique si besoin.",
                );
            }
        } catch {
            showWarning(
                "Appel Allo non rattaché",
                "Le résultat est bien enregistré. Seul l'appel Allo n'a pas pu y être rattaché (pas de connexion).",
            );
        }
    };

    // Anti-doublon (lib/ownership): this pane holds the company's lock while open; another
    // SDR's company, one being worked by someone else, or an HS one is read-only here.
    const ownershipCompanyId = contact?.companyId || company?.id || companyId || null;
    const ownership = useCompanyOwnership({ companyId: ownershipCompanyId, contactId, enabled: isOpen });
    const callBlockedReason = ownership.blockedReason;
    const companyVersionField = ownership.view?.version ? { companyVersion: ownership.view.version } : {};
    /** « Définir principal » (anti-doublon §5): first in the queue, owner and HS untouched. */
    const makePrincipal = async (targetId: string) => {
        if (!ownershipCompanyId) return;
        const json = await fetch(`/api/sdr/companies/${encodeURIComponent(ownershipCompanyId)}/primary-contact`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contactId: targetId }),
        }).then((r) => r.json()).catch(() => null);
        if (!json?.success) return showError("Contact principal", json?.error ?? "Impossible de changer le contact principal.");
        ownership.absorb(json.data?.ownership);
        success("Contact principal", "Il passe en tête de votre file pour cette société.");
        queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
    };
    // « Orienté vers un autre interlocuteur »: who, before saving.

    const addActionMutation = useMutation({
        mutationFn: async ({ andNext, result: resultOverride }: { andNext?: boolean; result?: string }) => {
            // No person on screen: nobody leaves the queue, the company is still called.
            const result = resultOverride ?? (newActionResult === WRONG_PERSON_CODE && !contactId ? "BARRAGE_STANDARD" : newActionResult);
            // Who this save is for, captured now: the outcome is told for this prospect even
            // if the SDR has moved to another one by then.
            const ctx: SaveContext = {
                key: prospectKey,
                contactId: contactId ?? null,
                companyId,
                name: contact ? displayName : company?.name ?? "ce prospect",
                result,
                andNext: !!andNext,
            };
            const callToLink = linkedAlloCallRef.current;
            const callbackDate = newCallbackDateValue;
            const fail = (message: string, kind: SaveErrorKind = "invalid") => new SaveError(message, kind, ctx);
            const campaignId = activeCampaign?.id;
            if (!campaignId)
                throw fail(
                    campaignsFailed
                        ? "Les campagnes de la mission n'ont pas pu être chargées. Cliquez sur Réessayer au-dessus des résultats."
                        : "Aucune campagne active sur cette mission : prévenez votre manager.",
                );
            if (!result) throw fail("Choisissez un résultat.");
            if (rightContactPending) throw fail("Ajoutez d'abord le bon contact, ou videz ses champs.");
            if (callBlockedReason) throw fail(callBlockedReason);
            if (result === REDIRECT_RESULT && !redirectChoice) throw fail("Indiquez vers qui l'appel a été orienté : un contact, un nouveau contact, ou à identifier.");
            if (!resultOverride && textFieldRequiredForResult && !noteDraft.live.current.trim()) {
                noteRef.current?.focus();
                throw fail(
                    isRefusalResult
                        ? "Écrivez la raison du refus."
                        : isOutOfTargetResult
                            ? "Écrivez pourquoi il est hors cible."
                            : "Ce résultat demande une note."
                );
            }
            const selectedCampaign = activeCampaign;
            const channel = (selectedCampaign?.mission?.channel ?? "CALL") as "CALL" | "EMAIL" | "LINKEDIN";
            let res: Response;
            try {
                res = await fetch("/api/actions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contactId: contactId || undefined,
                        companyId: contactId ? undefined : companyId,
                        campaignId,
                        ...(telephonyCallId && !(result === "ENVOIE_MAIL" && emailChoice === "send") ? { telephonyCallId } : {}),
                        channel: result === "ENVOIE_MAIL" && emailChoice === "send" ? "EMAIL" : channel,
                        result: result,
                        ...companyVersionField,
                        ...(result === REDIRECT_RESULT && redirectChoice ? { redirect: redirectChoice } : {}),
                        note: noteDraft.live.current.trim() || undefined,
                        callbackDate:
                            isCallbackResult(result) && callbackDate
                                ? new Date(callbackDate).toISOString()
                                : result === "MEETING_BOOKED" && rdvDate
                                    ? new Date(rdvDate).toISOString()
                                    : undefined,
                        ...(result === "MEETING_BOOKED" && {
                            meetingType: meetingType || undefined,
                            meetingCategory: meetingCat || undefined,
                            meetingAddress: meetingAddress?.trim() || undefined,
                            meetingJoinUrl: meetingJoinUrl?.trim() || undefined,
                            meetingPhone: meetingPhone?.trim() || undefined,
                        }),
                        ...(!resultOverride && exclusionPanel.armed && exclusionPanel.reason.trim().length >= 3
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
            } catch {
                // fetch() rejects only when the request could not leave.
                throw fail(OFFLINE_MESSAGE, "offline");
            }
            const json = await res.json().catch(() => null);
            if (!json?.success) {
                // Refused by the anti-doublon rules: the pane turns read-only with the reason.
                if (json?.ownership) {
                    ownership.absorb(json.ownership, json.error ?? null);
                    throw fail(frenchServerError(json.error, "Cette société n'est plus disponible pour vous."), "refused");
                }
                throw fail(frenchServerError(json?.error), "server");
            }
            ownership.absorb(json.data?.ownership);

            // The action is stored even if the exclusion failed: say so rather
            // than letting the SDR believe the prospect is off the list.
            if (json.data?.exclusionError) {
                showError("Exclusion non enregistrée", `Le résultat est enregistré, mais pas l'exclusion : ${frenchServerError(json.data.exclusionError)}`);
            } else if (json.data?.exclusion) {
                const n = Number(json.data.exclusion.appliedContacts) || 0;
                success(
                    "Retiré de la prospection",
                    `${json.data.exclusion.label}. ${n === 1 ? "1 contact concerné" : `${n} contacts concernés`}.`
                );
            }

            const newActionId = json.data?.id as string | undefined;
            // An absent RDV booked again is the first RDV moved in place: its call
            // recording stays the first call's, so nothing is attached over it.
            const rebookedAbsent = Boolean(json.data?.rebookedAbsent);
            const missionChannel = (selectedCampaign?.mission?.channel ?? "CALL") as string;
            if (newActionId && !rebookedAbsent && missionChannel === "CALL") {
                await attachPickedAlloCall(newActionId, callToLink);
            }

            return { andNext, rebookedAbsent, result, actionId: newActionId ?? null, instant: !!resultOverride, ctx, callbackDate };
        },
        onSuccess: ({ andNext, rebookedAbsent, result, actionId, instant, ctx, callbackDate }) => {
            clearCallDraft(ctx.key);
            const stillHere = prospectKeyRef.current === ctx.key;
            trackActionLogged({
                leadId: ctx.contactId || ctx.companyId,
                channel: result === "ENVOIE_MAIL" ? "EMAIL" : (activeCampaign?.mission?.channel ?? "CALL"),
                result: result,
                companyName: stillHere ? company?.name : undefined,
                hasCallbackDate: Boolean(callbackDate),
                callbackDate: callbackDate || undefined,
                isMeetingBooked: result === "MEETING_BOOKED",
            });
            const label = statusLabels[result] ?? result;
            if (rebookedAbsent) {
                success("RDV replanifié", "L'absence est levée : le RDV repasse « À venir »");
            } else if (instant && actionId) {
                // Instant result: the pane moves on; the strip at its top offers « Annuler ».
                setUndo({ actionId, label, name: ctx.name, companyId: ctx.companyId, contactId: ctx.contactId, reopen: true });
            } else {
                success("Action enregistrée", stillHere ? `${label} ajouté à l'historique.` : `${label} enregistré pour ${ctx.name}.`);
            }
            setSaveAnnounce(`${label} enregistré pour ${ctx.name}.`);
            if (stillHere) {
                setNewActionNote("");
                setExclusionPanel(EMPTY_EXCLUSION_PANEL);
                setNewActionResult("");
                setNewCallbackDateValue("");
                setLinkedAlloCall(null);
                setRedirectChoice(null);
                setSaveError(null);
                setAiUndo(null);
            }
            queryClient.invalidateQueries({ queryKey: actionsQueryKey });
            if (rebookedAbsent) queryClient.invalidateQueries({ queryKey: ABSENT_RDV_ALERT_QUERY_KEY });
            onActionRecorded?.();
            // Only the prospect that was saved moves the queue on, never the one after it.
            if (andNext && onValidateAndNext && stillHere) {
                focusPaneOnNextRef.current = true;
                onValidateAndNext();
            }
        },
        onError: (err: Error) => {
            const se = err instanceof SaveError ? err : null;
            openReplayTracker.trackError(err, { context: "add_action", leadId: se ? se.ctx.contactId || se.ctx.companyId : contactId || companyId });
            const title = se?.kind === "offline" ? "Pas de connexion" : se?.kind === "invalid" ? "Il manque quelque chose" : "Action non enregistrée";
            const message = se ? se.message : frenchServerError(err.message);
            if (se && se.ctx.key !== prospectKeyRef.current) {
                // The SDR has moved on: that prospect's input is still in its draft.
                showError(`Action non enregistrée pour ${se.ctx.name}`, `${message} Sa saisie est gardée : rouvrez sa fiche pour réessayer.`);
                return;
            }
            if (se?.kind === "invalid") {
                showError(title, message);
                return;
            }
            // An instant « Pas de réponse » that failed: show it picked, so Réessayer saves it.
            if (se && se.ctx.result && !newActionResult) setNewActionResult(se.ctx.result);
            setSaveError({ title, message, retry: se?.kind !== "refused", andNext: se?.ctx.andNext ?? false });
            setSaveAnnounce(`${title}. ${message}`);
            showError(title, message);
        },
        onSettled: () => {
            savingRef.current = false;
        },
    });

    /** One save at a time: the guard is set before React re-renders, so a double key press is dropped. */
    const runSave = (vars: { andNext?: boolean; result?: string }) => {
        if (savingRef.current) return;
        savingRef.current = true;
        setSaveError(null);
        addActionMutation.mutate(vars);
    };

    // The booking drawer opens for every RDV. With a client calendar the SDR books the
    // slot in it (that is where the commercial is picked); without one they enter the
    // date, type and place by hand. Saving "RDV pris" with only a note would create a
    // meeting with no date.
    const canOpenBooking = Boolean((contactId && contact) || (companyId && company));

    // Instant result: « Pas de réponse » needs nothing more. Picking it saves it and
    // moves to the next prospect, with « Annuler » for a few seconds.
    const isInstantResult = (code: string) =>
        docked &&
        !!onValidateAndNext &&
        code === "NO_RESPONSE" &&
        !newActionNote.trim() &&
        !!activeCampaign;
    /** The last instant save, with « Annuler » for a few seconds. `reopen`: undoing brings that prospect back. */
    const [undo, setUndo] = useState<{ actionId: string; label: string; name: string; companyId: string; contactId: string | null; reopen: boolean } | null>(null);
    const [undoing, setUndoing] = useState(false);
    useEffect(() => {
        if (!undo) return;
        const t = setTimeout(() => setUndo(null), UNDO_SECONDS * 1000);
        return () => clearTimeout(t);
    }, [undo]);
    const undoLast = async () => {
        if (!undo || undoing) return;
        setUndoing(true);
        const res = await fetch(`/api/actions/${undo.actionId}`, { method: "DELETE" }).catch(() => null);
        setUndoing(false);
        if (!res || (!res.ok && res.status !== 404)) {
            showError(
                "Annulation impossible",
                res ? "Le délai est peut-être dépassé. Corrigez le résultat depuis l'historique du prospect." : "Pas de connexion. Réessayez dans un instant.",
            );
            return;
        }
        const back = undo;
        setUndo(null);
        onActionRecorded?.();
        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
        success("Annulé", `${back.label} retiré pour ${back.name}.`);
        if (!back.reopen) return;
        if (onReopen) onReopen(back.companyId, back.contactId);
        else onOpenCompany?.(back.companyId, back.contactId);
    };
    const pickResult = (code: string) => {
        // A save in flight: the key is for this prospect's result, not a second save.
        if (savingRef.current) return;
        if (isInstantResult(code)) {
            runSave({ andNext: true, result: code });
            return;
        }
        setNewActionResult(code);
        if (getRequiresNote(code)) setTimeout(() => noteRef.current?.focus(), 0);
    };

    const handleAddAction = (andNext?: boolean) => {
        if (savingRef.current) return;
        if (newActionResult === "MEETING_BOOKED" && canOpenBooking) {
            // « Valider et suivant » on an RDV: the pane moves on once the booking is saved.
            bookingAndNextRef.current = !!andNext;
            setShowBookingDrawer(true);
            showInfo(
                hasClientCalendar ? "Choisissez le créneau" : "Renseignez le RDV",
                hasClientCalendar
                    ? "Le RDV est enregistré une fois le créneau réservé dans le calendrier."
                    : "Pas de calendrier client : indiquez la date et le type du RDV, puis confirmez.",
            );
            return;
        }
        runSave({ andNext });
    };

    // ── Edit / delete an existing action (fix status without duplicating) ───────

    const startEditAction = useCallback((a: ActionItem) => {
        setEditingActionId(a.id);
        setEditActionResult(canonicalStatus(a.result));
        setEditActionNote(a.note ?? "");
    }, []);

    const cancelEditAction = useCallback(() => {
        setEditingActionId(null);
        setEditActionResult("");
        setEditActionNote("");
    }, []);

    const updateActionMutation = useMutation({
        mutationFn: async ({ actionId, result, note }: { actionId: string; result?: string; note: string }) => {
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
        onError: (err: Error) => showError("Modification non enregistrée", err instanceof TypeError ? "Pas de connexion. Vos modifications sont gardées, réessayez dans un instant." : frenchServerError(err.message)),
    });

    const handleSaveEditAction = () => {
        if (!editingActionId || !editActionResult) return;
        // Only a status the user changed is sent: an older code survives an edit of its note.
        const before = actions.find((a) => a.id === editingActionId)?.result ?? "";
        updateActionMutation.mutate({
            actionId: editingActionId,
            result: editActionResult === canonicalStatus(before) ? undefined : editActionResult,
            note: editActionNote,
        });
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
        onError: (err: Error) => showError("Modification non enregistrée", err instanceof TypeError ? "Pas de connexion. Vos modifications sont gardées, réessayez dans un instant." : frenchServerError(err.message)),
    });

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
            success("Contact enregistré", "Les modifications sont enregistrées.");
        },
        onError: (err: Error) => showError("Modification non enregistrée", err instanceof TypeError ? "Pas de connexion. Vos modifications sont gardées, réessayez dans un instant." : frenchServerError(err.message)),
    });

    const handleSaveContact = () => saveContactMutation.mutate();

    // Quick fixes from the fiche (rename, main number): refresh the fiche and its history.
    const afterQuickFix = () => {
        queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
        queryClient.invalidateQueries({ queryKey: contactHistoryKey(contactId) });
    };
    /** A fact edited in the pane header: refresh what shows it (the company also feeds the contact's line). */
    const afterHeaderEdit = (scope: "contact" | "company") => {
        if (scope === "contact") afterQuickFix();
        queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
    };
    /** A number typed where the call strip said « Aucun numéro »: on the contact when there is one, else the switchboard. */
    const addPhoneFromStrip = async (num: string) => {
        try {
            if (contactId) await patchContact(contactId, { phone: num });
            else if (companyId) await patchCompany(companyId, { phone: num });
            afterQuickFix();
            queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
            // The queue row stops saying « Sans numéro ».
            onProspectAdded?.();
            success("Numéro ajouté", contactId ? "Enregistré comme ligne directe du contact." : "Enregistré comme standard de la société.");
        } catch (e) {
            showError("Numéro non enregistré", e instanceof Error ? e.message : "Réessayez dans un instant.");
            throw e;
        }
    };
    /** « Trouver avec l'IA »: the web search lives in the Fiche tab; open it there. */
    const findPhoneWithAi = () => {
        setPaneTab("fiche");
        requestAnimationFrame(() => {
            const el = document.getElementById("pane-ai-enrichment");
            el?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            el?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
        });
    };
    const [promotingPhone, setPromotingPhone] = useState<string | null>(null);
    /** Makes `num` the contact's main number; the old main one joins the other numbers. */
    const promotePhone = async (num: string) => {
        if (!contactId || !contact) return;
        setPromotingPhone(num);
        try {
            const others = readAdditionalPhones(contact.additionalPhones).filter((p) => p !== num);
            await patchContact(contactId, { phone: num, additionalPhones: contact.phone ? [contact.phone, ...others] : others });
            afterQuickFix();
            success("Numéro principal changé", `${num} est maintenant le numéro principal.`);
        } catch (e) {
            showError("Numéro principal inchangé", e instanceof Error ? frenchServerError(e.message) : "Le numéro principal n'a pas été changé. Réessayez.");
        } finally {
            setPromotingPhone(null);
        }
    };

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
            success("Société enregistrée", "Les modifications sont enregistrées.");
        },
        onError: (err: Error) => showError("Modification non enregistrée", err instanceof TypeError ? "Pas de connexion. Vos modifications sont gardées, réessayez dans un instant." : frenchServerError(err.message)),
    });

    const handleSaveCompany = () => saveCompanyMutation.mutate();
    /** Why the docked save cannot go yet, shown where the hint sits (and read out). */
    const [blockedHint, setBlockedHint] = useState<string | null>(null);
    useEffect(() => setBlockedHint(null), [newActionResult, newActionNote, contactId, companyId]);

    const canSubmit =
        !!newActionResult &&
        !rightContactPending &&
        !callBlockedReason &&
        (newActionResult !== REDIRECT_RESULT || !!redirectChoice) &&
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

    /** Single-key shortcuts can be turned off in the SDR settings: hints hide with them. */
    const shortcutsOn = useSingleKeyShortcuts();
    // Docked pane keys, outside text fields and dialogs: C calls the number on screen, E writes an email.
    const dialRef = useRef<() => void>(() => {});
    useEffect(() => {
        if (!isOpen || !docked) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            const key = e.key.toLowerCase();
            if (key === "c") {
                e.preventDefault();
                setPaneTab("appel");
                dialRef.current();
            } else if (key === "e") {
                e.preventDefault();
                setMessageKind("email");
                setPaneTab("messages");
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, docked]);

    // Docked pane: Ctrl / ⌘ + Entrée saves from anywhere in the pane, the note included
    // (and moves on to the next prospect when the page offers it). One listener; the
    // ref reads this render's form (set after trySubmit below).
    const ctrlEnterRef = useRef<(() => boolean) | null>(null);
    useEffect(() => {
        if (!isOpen || !docked) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.repeat) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            if (ctrlEnterRef.current?.()) e.preventDefault();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, docked]);

    // ── Render guards (after every hook) ───────────────────────────────────────

    if (!isOpen) return null;

    /** Why this prospect must not be called now (exclusion first, then the anti-doublon lock). */
    const dialBlocked: string | null = activeExclusion
        ? `Ce prospect ne doit plus être appelé${activeExclusion.reason ? ` : ${activeExclusion.reason}` : "."}`
        : callBlockedReason;

    /**
     * The docked save buttons stay enabled: a click that cannot save yet says why
     * and moves focus to what is missing, instead of a pale button with no answer.
     */
    const trySubmit = (andNext: boolean) => {
        if (savingRef.current || addActionMutation.isPending) return;
        if (canSubmit) return handleAddAction(andNext);
        // Say what is missing, and put the focus on it.
        let hint = "Complétez le formulaire pour enregistrer";
        let target: HTMLElement | null = null;
        const firstField = (id: string) =>
            document.getElementById(id)?.querySelector<HTMLElement>('input:not([disabled]), textarea, [role="radio"][tabindex="0"], button:not([disabled])') ?? null;
        if (callBlockedReason) {
            hint = `Enregistrement impossible : ${callBlockedReason}`;
            target = document.getElementById("pane-ownership-banner");
        } else if (!newActionResult) {
            hint = "Choisissez d'abord le résultat de l'appel";
            target = document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Résultat de l\'appel"] [role="radio"][tabindex="0"]');
        } else if (newActionResult === REDIRECT_RESULT && !redirectChoice) {
            hint = "Indiquez vers qui l'appel a été orienté";
            target = firstField("pane-redirect");
        } else if (rightContactPending) {
            hint = "Ajoutez d'abord le bon contact, ou videz ses champs";
            target = firstField("pane-barrage");
        } else if (textFieldRequiredForResult && !newActionNote.trim()) {
            hint = isRefusalResult || isOutOfTargetResult ? "Indiquez la raison" : "Ce résultat demande une note";
            target = document.getElementById("action-note");
        } else if (exclusionPanel.armed && exclusionPanel.reason.trim().length < 3) {
            hint = "Précisez le motif d'exclusion (3 caractères minimum)";
            target = document.getElementById("pane-exclusion")?.querySelector<HTMLElement>('input[type="text"]') ?? null;
        }
        setBlockedHint(hint);
        if (target) {
            target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            target.focus({ preventScroll: true });
        }
    };
    ctrlEnterRef.current = () => {
        if (paneTab !== "appel" || isEmailMode) return false;
        trySubmit(!!onValidateAndNext);
        return true;
    };
    /** Retry of a failed save, same choice (with or without moving on). */
    const retrySave = () => {
        if (!saveError) return;
        handleAddAction(saveError.andNext);
    };
    const saveErrorBox = saveError ? (
        <div role="alert" className="mb-3 flex items-start gap-3 rounded-panel bg-danger-soft px-3 py-2.5 text-[13px] text-danger-ink">
            <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={2} absoluteStrokeWidth aria-hidden />
            <div className="min-w-0 flex-1">
                <p className="font-semibold">{saveError.title}</p>
                <p className="mt-0.5 text-ink-2">{saveError.message}</p>
            </div>
            {saveError.retry && (
                <Button type="button" variant="secondary" size="sm" onClick={retrySave} isLoading={addActionMutation.isPending} className="shrink-0">
                    Réessayer
                </Button>
            )}
        </div>
    ) : null;
    /** The chosen callback date, shown in the footer so the SDR checks it before saving. */
    const footerWhen =
        newActionResult && isCallbackResult(newActionResult) && newCallbackDateValue ? describeWhen(newCallbackDateValue) : null;

    // Docked: the save lives in the pane footer, outside the scroll, on the « Appel » tab.
    const selectedColor = newActionResult ? statusColor(newActionResult) : null;
    const selectedKey = callStatus(newActionResult)?.key;
    const paneFooter =
        docked && paneTab === "appel" && !isEmailMode && !campaignsLoading && !!activeCampaign ? (
            <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1" aria-live="polite">
                    {blockedHint ? (
                        <p className="text-[12px] font-medium text-warning-ink">{blockedHint}</p>
                    ) : newActionResult ? (
                        <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-ink">
                            <span className="size-2 shrink-0 rounded-full" style={{ background: selectedColor ?? "var(--ds-line-strong)" }} aria-hidden />
                            <span className="truncate" title={footerWhen ? `${statusLabels[newActionResult] ?? newActionResult}, ${footerWhen}` : undefined}>
                                {statusLabels[newActionResult] ?? newActionResult}
                                {footerWhen && <span className="font-normal text-ink-2">, {footerWhen}</span>}
                            </span>
                        </p>
                    ) : shortcutsOn ? (
                        <p className="text-[12px] text-ink-3">
                            Choisissez un résultat, touches <Kbd className="h-4 px-1">1</Kbd> à <Kbd className="h-4 px-1">9</Kbd>, <Kbd className="h-4 px-1">0</Kbd>, <Kbd className="h-4 px-1">M</Kbd>, <Kbd className="h-4 px-1">O</Kbd> et <Kbd className="h-4 px-1">S</Kbd>
                        </p>
                    ) : (
                        <p className="text-[12px] text-ink-3">Choisissez un résultat</p>
                    )}
                    {newActionResult && !blockedHint && (
                        <p className="mt-0.5 text-[12px] text-ink-3">
                            {!canSubmit && textFieldRequiredForResult && !newActionNote.trim() ? (
                                <span className="text-warning-ink">{isRefusalResult || isOutOfTargetResult ? "La raison est requise" : "Une note est requise"}</span>
                            ) : (
                                <>
                                    {selectedKey && shortcutsOn && <><Kbd className="h-4 px-1">{selectedKey}</Kbd> encore ou </>}
                                    <Kbd className="h-4 px-1">Ctrl</Kbd> + <Kbd className="h-4 px-1">Entrée</Kbd> pour {onValidateAndNext ? "valider et passer au suivant" : "enregistrer"}
                                </>
                            )}
                        </p>
                    )}
                </div>
                {onValidateAndNext ? (
                    <>
                        <Button type="button" variant="secondary" size="sm" onClick={() => trySubmit(false)} aria-disabled={!canSubmit} className="shrink-0">
                            Enregistrer
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => trySubmit(true)}
                            aria-disabled={!canSubmit}
                            isLoading={addActionMutation.isPending}
                            className="shrink-0 gap-1.5"
                        >
                            Valider &amp; suivant
                            <ChevronRight className="size-4" aria-hidden="true" />
                        </Button>
                    </>
                ) : (
                    <Button type="button" variant="primary" size="sm" onClick={() => trySubmit(false)} aria-disabled={!canSubmit} isLoading={addActionMutation.isPending} className="shrink-0 gap-1.5">
                        <Check className="size-4" aria-hidden="true" />
                        Enregistrer
                    </Button>
                )}
            </div>
        ) : undefined;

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
    const paneStatus = lastAction
        ? { label: lastAction.label, when: relativeDay(lastAction.at), fresh: false }
        : actionsLoading
          ? null
          : { label: "Nouveau", fresh: true };
    const headcountText = company ? companyHeadcountText(company.size, company.customData) : null;
    const revenueText = company ? companyRevenueText(company.customData) : null;
    const ficheFacts: FicheFact[] = [];
    if (contact?.title) ficheFacts.push({ label: "Fonction", value: contact.title });
    // The dialled number is in the call strip; the others are listed here once.
    const dialledKey = phoneKeyOf(primaryPhone?.number);
    // A fiche row dials through the softphone like the main button: the call is linked to
    // the fiche and reaches the daily count (a bare tel: link did neither).
    const dialFromFiche = (p: LabelledPhone) => {
        if (dialBlocked) {
            showError("Appel bloqué", dialBlocked);
            return;
        }
        const handled = softphoneDial({
            phone: p.number,
            contactId: p.owner === "company" ? null : contactId,
            companyId,
            campaignId: activeCampaign?.id ?? null,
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
    // Name, sector, size and country are in the « Société » card, edited in place.
    if (revenueText) ficheFacts.push({ label: "CA", value: revenueText });
    const shownTexts = new Set([headcountText, revenueText].filter(Boolean).map((t) => String(t).trim()));
    const companyCardKeys = companyExtraKeys(company?.customData);
    const ficheExtras = [contact?.customData, company?.customData].flatMap((data) =>
        data && typeof data === "object"
            ? Object.entries(data as Record<string, unknown>)
                  .filter(([key, v]) => key !== "additionalPhones" && v != null && v !== "" && typeof v !== "object")
                  .filter(([key]) => data !== company?.customData || !companyCardKeys.has(key))
                  .filter(([, v]) => !shownTexts.has(String(v).trim()))
                  .map(([key, v]) => ({ label: formatCustomLabel(key), value: String(v) }))
            : [],
    );
    const prospectOriginText = prospectOrigin
        ? `Ajoutée par ${prospectOrigin.addedByName} le ${new Date(prospectOrigin.at).toLocaleDateString("fr-FR")}, ${
              prospectOrigin.source === "REFERRAL" && prospectOrigin.referrer
                  ? `recommandée par ${prospectOrigin.referrer.label}`
                  : PROSPECT_SOURCE_LABELS[prospectOrigin.source]
          }${prospectOrigin.note ? ` : ${prospectOrigin.note}` : ""}`
        : null;

    /** The number on screen, through the in-app phone (tel: otherwise). C from the keyboard. */
    const dialPrimary = () => {
        if (!primaryPhone || callHere === "live") return;
        if (dialBlocked) {
            showError("Appel bloqué", dialBlocked);
            return;
        }
        const handled = softphoneDial({
            phone: primaryPhone.number,
            contactId: primaryPhone.label === "Société" ? null : contactId,
            companyId,
            campaignId: activeCampaign?.id ?? null,
            label: displayName,
            sublabel: company?.name && company.name !== displayName ? company.name : null,
        });
        if (!handled) window.open(`tel:${primaryPhone.number}`, "_self");
    };
    dialRef.current = dialPrimary;

    const ownershipBanner = callBlockedReason ? (
        <div id="pane-ownership-banner" tabIndex={-1} role="status" className="mx-3 mt-2 rounded-panel bg-warning-soft px-3 py-2.5 text-[13px] text-warning-ink outline-none">
            <p className="font-semibold">{ownership.view?.blocked ? "Appels bloqués" : "Consultation seulement"}</p>
            <p className="mt-0.5 text-ink-2">
                {callBlockedReason} Vous pouvez lire la fiche et son historique, pas appeler ni enregistrer de résultat.
            </p>
        </div>
    ) : null;

    const callActions = (
        <>
            {/* Docked: the banner sits above the tabs, read on every tab. */}
            {!docked && ownershipBanner}
            {/* ── Quick Action Bar ── (docked: one compact call strip) */}
            {docked ? (
                inPane("appel") && (
                    <ProspectCallStrip
                        keyHints={shortcutsOn}
                        blockedReason={dialBlocked}
                        phone={primaryPhone?.number ?? null}
                        phoneKind={primaryPhone?.label === "Société" ? "Standard" : "Direct"}
                        who={primaryLabelled?.owner === "colleague" ? primaryLabelled.ownerName : null}
                        hint={standardHint(primaryLabelled, labelledPhones)}
                        live={callHere === "live"}
                        onHangup={softphoneHangup}
                        onCall={dialPrimary}
                        email={primaryEmail}
                        onEmail={() => {
                            setMessageKind("email");
                            setPaneTab("messages");
                        }}
                        linkedin={contact?.linkedin ?? null}
                        website={company?.website ?? null}
                        onAddPhone={contactId || companyId ? addPhoneFromStrip : undefined}
                        addPhoneLabel={contactId ? "Ligne directe" : "Standard de la société"}
                        onFindPhone={showCompanyAiEnrichment && company ? findPhoneWithAi : undefined}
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
                            aria-disabled={!!dialBlocked}
                            title={dialBlocked ?? undefined}
                            // Same path as the docked strip and the C key (exclusion and lock checked there).
                            onClick={dialPrimary}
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
                                        placeholder="Fonction"
                                        aria-label="Fonction"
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
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                        <StatusPill status={contact.status} />
                                        {company?.principalContactId === contact.id && (
                                            <span className="inline-flex h-5 items-center rounded-full bg-primary-50 px-2 text-[12px] font-medium text-primary-800">
                                                Contact principal
                                            </span>
                                        )}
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
                                        aria-label="Enregistrer le contact"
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
                                        title="Mauvais interlocuteur : retirer ce contact de la file"
                                        aria-label="Mauvais interlocuteur : retirer ce contact de la file"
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
                                                        aria-label={`Faire de ${num || "ce numéro"} le numéro principal`}
                                                        title="Définir comme numéro principal"
                                                        disabled={!num.trim()}
                                                        onClick={() => {
                                                            const rest = (editContactData.additionalPhones ?? []).filter((_, i) => i !== idx);
                                                            setEditContactData({
                                                                ...editContactData,
                                                                phone: num,
                                                                additionalPhones: editContactData.phone ? [editContactData.phone, ...rest] : rest,
                                                            });
                                                        }}
                                                        className="h-8 rounded-lg px-2 text-[12px] font-medium text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-40 transition-colors"
                                                    >
                                                        Principal
                                                    </button>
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
                                                    <button
                                                        type="button"
                                                        onClick={() => void promotePhone(num)}
                                                        disabled={promotingPhone !== null}
                                                        aria-label={`Faire de ${num} le numéro principal`}
                                                        title="Définir comme numéro principal"
                                                        className="ml-0.5 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                                    >
                                                        {promotingPhone === num ? "…" : "Principal"}
                                                    </button>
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

                        {!isEditingContact && contactId && <ContactHistory contactId={contactId} />}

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
                    aria-label={docked ? "Société" : undefined}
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
                                            {", "}
                                            {prospectOrigin.source === "REFERRAL" && prospectOrigin.referrer
                                                ? `recommandée par ${prospectOrigin.referrer.label}`
                                                : PROSPECT_SOURCE_LABELS[prospectOrigin.source]}
                                            {prospectOrigin.note ? ` : ${prospectOrigin.note}` : ""}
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
                                        aria-label="Enregistrer la société"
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
                                                        {company.principalContactId === c.id && (
                                                            <span className="ml-1.5 text-[12px] font-medium text-primary-700">Principal</span>
                                                        )}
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
                                                                aria-disabled={!!callBlockedReason}
                                                                onClick={(e) => {
                                                                    if (!callBlockedReason) return;
                                                                    e.preventDefault();
                                                                    showError("Appel bloqué", callBlockedReason);
                                                                }}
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
                                                            title="Mauvais interlocuteur"
                                                            aria-label={`Mauvais interlocuteur : ${[c.firstName, c.lastName].filter(Boolean).join(" ") || "ce contact"}`}
                                                            className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                                        >
                                                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                                                        </button>
                                                        {company.principalContactId !== c.id && !callBlockedReason && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    void makePrincipal(c.id);
                                                                }}
                                                                className="ml-auto rounded-lg px-2 py-1 text-[12px] font-medium text-primary-700 hover:bg-primary-50 transition-colors active:scale-[0.96]"
                                                            >
                                                                Définir principal
                                                            </button>
                                                        )}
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

    /**
     * Escape or X: the pane closes at once. What was typed stays with this prospect
     * (PROSPECT_DRAFTS) and comes back when it reopens; a short notice says so.
     */
    const handleClose = () => {
        const d = draftNow();
        if (hasCallInput(d) || emailDraftHasText(d.emailTab) || emailDraftHasText(d.emailResult)) {
            showInfo("Saisie gardée", `Votre saisie pour ${contact ? displayName : company?.name ?? "ce prospect"} vous attend à sa réouverture.`);
        }
        onClose();
    };

    /** The last call, one line at the top of « Appel »: who called, when, what came out. */
    const lastCall = priorCallActions[0] ?? null;
    const lastCallLine = lastCall
        ? [
              `${statusLabels[lastCall.result] ?? lastCall.result.replaceAll("_", " ")}, ${relativeDay(lastCall.createdAt)}`,
              lastCall.sdr?.name ? `par ${lastCall.sdr.name}` : null,
          ]
              .filter(Boolean)
              .join(", ")
        : null;

    return (
        <Drawer
            isOpen={isOpen}
            onClose={handleClose}
            // Docked (calling): the name is the headline, bigger than the number in the call
            // strip, and can be corrected in place (pencil, Entrée, Échap).
            title={
                docked ? (
                    <ProspectPaneHeader
                        company={company}
                        contact={contact}
                        displayName={displayName}
                        status={paneStatus}
                        listName={company?.list?.name ?? null}
                        headcount={company && !company.size ? companyHeadcountText(company.size, company.customData) : null}
                        onSaved={afterHeaderEdit}
                        onError={(message) => showError("Modification non enregistrée", message)}
                    />
                ) : (
                    <ProspectIdentity name={contact ? displayName : null} company={company?.name} role={contact?.title} website={company?.website} compact={!docked} />
                )
            }
            // Docked: the identity alone (the mission is already chosen in the page toolbar).
            description={missionName && !docked ? `Mission : ${missionName}` : undefined}
            ariaLabel={`Fiche de ${displayName}`}
            size="lg"
            docked={docked}
            bodyClassName={docked ? cn("p-0", paneTab === "messages" && messageKind === "sms" && "flex flex-col") : undefined}
            headerActions={docked && queueNav ? <QueueNavControls nav={queueNav} /> : undefined}
            footer={paneFooter}

        >
            {/* Docked: what forbids the call is read first, above the tabs, whatever the tab. */}
            {docked && !loading && (activeExclusion || callBlockedReason) && (
                <div className="space-y-2 px-3 pt-2">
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
                    {ownershipBanner}
                </div>
            )}
            {docked && (
                <div className="sticky top-0 z-[2]">
                    <PaneTabs
                        label="Panneau prospect"
                        value={paneTab}
                        onChange={setPaneTab}
                        tabs={[
                            { id: "appel", label: "Appel", icon: PhoneCall, live: callHere === "live" },
                            ...(script ? [{ id: "script" as const, label: "Script", icon: ScrollText }] : []),
                            { id: "messages", label: "Messages", icon: MessageSquareText },
                            { id: "fiche", label: "Fiche", icon: IdCard },
                        ]}
                    />
                </div>
            )}
            <div
                className={cn(
                    docked && "cp-pane-body px-5 pb-8 pt-5",
                    // SMS: the thread fills the height left under the tabs.
                    docked && paneTab === "messages" && messageKind === "sms" && "flex min-h-0 flex-1 flex-col pb-0",
                )}
                {...(docked
                    ? { role: "tabpanel", id: paneTabPanelId("pane", paneTab), "aria-labelledby": paneTabId("pane", paneTab), tabIndex: -1 }
                    : {})}
            >
            {/* Read out after each save (the toast may be gone, or out of reach). */}
            <p className="sr-only" role="status" aria-live="polite">
                {saveAnnounce}
            </p>
            {undo && (
                <UndoStrip
                    key={undo.actionId}
                    label={undo.label}
                    name={undo.name}
                    busy={undoing}
                    onUndo={undoLast}
                    onDismiss={() => setUndo(null)}
                />
            )}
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
                <div ref={paneRootRef} className={cn("flex flex-col pb-4", docked ? "gap-6" : "gap-4", docked && paneTab === "messages" && messageKind === "sms" && "min-h-0 flex-1 pb-0")}>

                    {/* An excluded prospect stays open and readable — only the
                        queue drops it. The banner is the first thing read, so
                        nobody calls anyway or files a ticket about a "bug". */}
                    <div className={cn("contents", docked && paneTab !== "appel" && "hidden")}>
                    {!docked && activeExclusion && (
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

                    {docked && lastCall && lastCallLine && (
                        <p className="-mb-2 truncate text-[13px] text-ink-2" title={lastCall.note ? `${lastCallLine}. « ${lastCall.note} »` : lastCallLine}>
                            <span className="font-semibold text-ink">Dernier appel : </span>
                            {lastCallLine}
                            {lastCall.note && <span className="text-ink-3">. « {lastCall.note} »</span>}
                        </p>
                    )}
                    </div>

                    {!docked && !activeExclusion && company && (
                        <div className={cn("flex justify-end -mb-2", !inPane("appel") && "hidden")}>
                            <button
                                type="button"
                                onClick={() => setExcludeDialogOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors"
                                title={contactId ? "Ne plus appeler ce contact, ou toute la société" : "Ne plus appeler cette société"}
                            >
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                Ne plus appeler
                            </button>
                        </div>
                    )}

                    <div className={cn(docked && "order-2", !inPane("appel") && "hidden")}>
                        <HistoryFold folded={docked} count={actions.length} last={lastAction} loading={actionsLoading}>
                        <ActivityTimeline companyId={companyId ?? undefined} events={actionsToEvents(actions,statusLabels,callbackResultCodes)} loading={actionsLoading} truncated={actions.length >= ACTIONS_HISTORY_LIMIT} />
                        <details className="sdr-history-management"><summary>Gérer les activités : modifier ou supprimer</summary>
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
                                <p className="text-[12px] text-slate-500">Dernières interactions et contexte utile</p>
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
                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 flex-shrink-0" aria-hidden />
                                                <span className="font-semibold">{statusLabels[a.result] ?? a.result}</span>
                                                <span className="-ml-1.5 text-emerald-800/70">
                                                    , le{" "}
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
                                                    <span className="-ml-1.5 text-emerald-800/70">
                                                        , par <span className="font-medium">{a.sdr.name}</span>
                                                    </span>
                                                )}
                                                {getHistoryOrigin(a) && (
                                                    <span className="-ml-1.5 text-emerald-800/70">, {getHistoryOrigin(a)}</span>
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
                                            const Icon = resultIcon(a.result);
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
                                                            "absolute left-[-20px] top-2.5 w-4 h-4 rounded-full border-2 border-white shadow-md z-10 flex items-center justify-center ring-1 ring-black/5"
                                                        )}
                                                        style={{ background: statusColor(a.result) ?? "var(--ds-ink-3)" }}
                                                        aria-hidden="true"
                                                    >
                                                        <Icon className="w-2.5 h-2.5 text-white" />
                                                    </div>

                                                    {/* Card */}
                                                    <div
                                                        className={cn(
                                                            "rounded-2xl border transition-all duration-200",
                                                            "border-line",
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
                                                                        className="text-sm font-semibold text-ink"
                                                                    >
                                                                        {statusLabels[a.result] ?? a.result}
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
                                                                    label="Statut"
                                                                />
                                                                <textarea
                                                                    value={editActionNote}
                                                                    onChange={(e) => setEditActionNote(e.target.value)}
                                                                    aria-label="Note de cette activité"
                                                                    placeholder="Note (facultatif)"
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
                            {campaignsLoading ? (
                                <div className="space-y-3 py-2">
                                    <TextSkeleton lines={1} className="h-9 w-full" />
                                    <TextSkeleton lines={2} />
                                </div>
                            ) : campaignsFailed ? (
                                <LoadError
                                    variant="inline"
                                    what="les campagnes de la mission"
                                    onRetry={() => void refetchCampaigns()}
                                    retrying={campaignsFetching}
                                />
                            ) : !activeCampaign ? (
                                <p className="py-4 text-center text-[13px] text-ink-2">
                                    Aucune campagne active sur cette mission : aucun résultat ne peut être enregistré. Prévenez votre manager.
                                </p>
                            ) : (
                                <div className={docked ? "space-y-6" : "space-y-4"}>
                                    {docked ? (
                                        <div>
                                            <div className="mb-3 flex items-baseline justify-between gap-3">
                                                <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-ink text-balance">
                                                    Résultat de l&apos;appel<span className="sr-only"> (obligatoire)</span>
                                                </h3>
                                                {onValidateAndNext && shortcutsOn && (
                                                    // True to what the keys do: only « Pas de réponse » saves at once.
                                                    <p className="text-right text-[12px] text-ink-3 text-pretty">
                                                        {isInstantResult("NO_RESPONSE") ? (
                                                            <>
                                                                <Kbd className="h-5 min-w-5 px-1">1</Kbd> Pas de réponse : enregistre et passe au suivant
                                                            </>
                                                        ) : (
                                                            "Une touche choisit, la même touche valide"
                                                        )}
                                                    </p>
                                                )}
                                            </div>
                                            {saveErrorBox}
                                            <ResultPicker
                                                value={newActionResult}
                                                extra={extraResults}
                                                keys={paneTab === "appel"}
                                                onChange={pickResult}
                                                // A key while a save is in flight, or right after the move to
                                                // this prospect, was meant for the previous one: dropped.
                                                acceptKey={() => !savingRef.current && Date.now() - shownAtRef.current > 400}
                                                onConfirm={() => {
                                                    // The email has its own send button.
                                                    if (!isEmailMode) trySubmit(!!onValidateAndNext);
                                                }}
                                            />
                                        </div>
                                    ) : (
                                        <div>
                                            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                                                Résultat <span className="text-red-500" aria-hidden="true">*</span>
                                                <span className="sr-only">(obligatoire)</span>
                                            </h3>
                                            <ResultPicker value={newActionResult} extra={extraResults} keys={false} onChange={setNewActionResult} />
                                        </div>
                                    )}

                                    {/* ── « Envoi mail »: send it now, or only classify the call ── */}
                                    {newActionResult === "ENVOIE_MAIL" && (
                                        <div className="space-y-2">
                                            <SegmentedControl<"send" | "classify">
                                                ariaLabel="Que faire de l'email"
                                                size="sm"
                                                value={emailChoice}
                                                onChange={setEmailChoice}
                                                options={[
                                                    { value: "send", label: "Envoyer maintenant" },
                                                    { value: "classify", label: "Classer seulement" },
                                                ]}
                                            />
                                            <p className="text-[12px] text-ink-3" aria-live="polite">
                                                {emailChoice === "send"
                                                    ? "Écrivez l'email ici : l'appel est classé à l'envoi."
                                                    : "L'appel est classé « Envoi mail » avec votre note. L'email part plus tard."}
                                            </p>
                                        </div>
                                    )}
                                    {isEmailMode && (
                                        <EmailComposer
                                            key={shownKey}
                                            missionId={missionId}
                                            contactId={contactId}
                                            companyId={companyId}
                                            emails={composerEmails}
                                            onSent={(sent) => recordEmailSent(sent, "result")}
                                            canSendAndNext={!!onValidateAndNext}
                                            trigger="ENVOIE_MAIL"
                                            callNote={newActionNote}
                                            draft={emailResultDraft}
                                            onDraftChange={setEmailResultDraft}
                                        />
                                    )}

                                    {/* Contextual: when to call back, one tap, the picker only for an odd date */}
                                    {isCallbackResult(newActionResult) && (
                                        <CallbackQuickPick value={newCallbackDateValue} onChange={setNewCallbackDateValue} />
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
                                                        onClick={() => {
                                                            // Opened by hand: the pane stays on this prospect after the RDV.
                                                            bookingAndNextRef.current = false;
                                                            setShowBookingDrawer(true);
                                                        }}
                                                        className="gap-2 w-full"
                                                    >
                                                        <Calendar className="w-4 h-4" aria-hidden="true" />
                                                        {hasClientCalendar ? "Ouvrir le calendrier client" : "Saisir le RDV"}
                                                    </Button>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {newActionResult === REDIRECT_RESULT && (
                                        <div id="pane-redirect">
                                        <RedirectPanel
                                            key={contactId ?? companyId}
                                            companyId={contact?.companyId || company?.id || companyId}
                                            calledContactId={contactId ?? null}
                                            contacts={company?.contacts ?? []}
                                            choice={redirectChoice}
                                            onChoose={setRedirectChoice}
                                            onAdded={() => queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) })}
                                        />
                                        </div>
                                    )}

                                    {(newActionResult === "BARRAGE_STANDARD" || newActionResult === WRONG_PERSON_CODE) && (
                                        <div id="pane-barrage">
                                        <BarragePanel
                                            key={contactId ?? companyId}
                                            companyId={contact?.companyId || company?.id || companyId}
                                            leaving={newActionResult === WRONG_PERSON_CODE && contactId ? [contact?.firstName, contact?.lastName].filter(Boolean).join(" ") || "Ce contact" : null}
                                            onDraft={setRightContactPending}
                                            onAdded={() => {
                                                queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerCompanyKey(companyId) });
                                                if (contactId) queryClient.invalidateQueries({ queryKey: sdrUnifiedDrawerContactKey(contactId) });
                                            }}
                                            onOpenContact={onContactSelect}
                                        />
                                        </div>
                                    )}

                                    {/* Note */}
                                    {!isEmailMode && (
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
                                        <NoteReasons reasons={callStatus(newActionResult)?.reasons ?? []} note={newActionNote} onChange={setNewActionNote} />
                                        <div className="relative">
                                            <NoteField
                                                id="action-note"
                                                ref={noteRef}
                                                draft={noteDraft}
                                                placeholder={notePlaceholder}
                                                rows={3}
                                                maxLength={NOTE_MAX}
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
                                        {aiUndo && (
                                            <div className="mt-2 flex items-center gap-3 rounded-control bg-surface-2 px-3 py-2 text-[12px] text-ink-2" role="status">
                                                <AiMark className="size-3.5 shrink-0" aria-hidden="true" />
                                                <p className="min-w-0 flex-1">
                                                    Note remplacée par le résumé IA{aiUndo.cut ? ", coupé à 500 caractères" : ""}.
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setNewActionNote(aiUndo.note);
                                                        setAiUndo(null);
                                                    }}
                                                    className={cn("shrink-0 rounded-control px-2 py-1 font-semibold text-ink hover:bg-surface active:scale-[0.96] transition-[background-color,transform] duration-150 motion-reduce:transition-none", FOCUS_RING)}
                                                >
                                                    Revenir à ma note
                                                </button>
                                            </div>
                                        )}
                                        <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
                                            {/* Shown once there is something to summarise: no pale button with no reason. */}
                                            {(summarizeNoteMutation.isPending ||
                                                !!newActionNote.trim() ||
                                                !!linkedAlloCall?.summary?.trim() ||
                                                !!linkedAlloCall?.transcript?.length ||
                                                !!linkedAlloCall?.transcription?.trim()) && (
                                            <button
                                                type="button"
                                                onClick={handleSummarizeWithAi}
                                                disabled={summarizeNoteMutation.isPending}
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
                                            )}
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
                                            {/* Read out only near the limit: not at every key. */}
                                            <p
                                                id="note-char-count"
                                                className={cn(
                                                    "ml-auto text-[12px] tabular-nums",
                                                    newActionNote.length >= NOTE_MAX - 50 ? "font-semibold text-warning-ink" : "text-ink-3",
                                                    docked && newActionNote.length < NOTE_MAX - 100 && "sr-only",
                                                )}
                                                aria-live={newActionNote.length >= NOTE_MAX - 50 ? "polite" : "off"}
                                                aria-atomic="true"
                                            >
                                                {newActionNote.length}/{NOTE_MAX}
                                                {newActionNote.length >= NOTE_MAX && <span className="sr-only"> : limite atteinte</span>}
                                            </p>
                                        </div>
                                    </div>
                                    )}

                                    {/* Ne plus contacter — shown only for statuses that are a real
                                        dead end, so the routine SKIPs stay a single click. */}
                                    {!isEmailMode && statusIsFinal && (
                                        <div id="pane-exclusion">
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
                                        </div>
                                    )}

                                    {/* Submit — hidden when ENVOIE_MAIL (email panel has its own send).
                                        Docked: in the pane footer instead, always in reach. */}
                                    {!isEmailMode && !docked && saveErrorBox}
                                    {!isEmailMode && !docked && (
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

                    {docked && inPane("appel") && <div className="order-1">{callActions}</div>}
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
                    {/* Fiche: who they are, every number and address, the account — and editing */}
                    {docked && paneTab === "fiche" && (
                        <div className="space-y-3">
                            {isEditingContact || isEditingCompany ? (
                                ficheSections
                            ) : (
                                <>
                                {company && (
                                    <CompanyFields
                                        company={company}
                                        headcount={!company.size ? headcountText : null}
                                        onSaved={() => afterHeaderEdit("company")}
                                        onError={(m) => showError("Société non enregistrée", m)}
                                    />
                                )}
                                <ProspectFiche
                                    facts={ficheFacts}
                                    extras={ficheExtras}
                                    note={prospectOriginText}
                                    enrichment={
                                        showCompanyAiEnrichment && company ? (
                                            <div id="pane-ai-enrichment">
                                                <CompanyAiEnrichment companyId={company.id} company={company} onApplied={handleGooglePhoneApplied} />
                                            </div>
                                        ) : null
                                    }
                                    hasContact={!!contact}
                                    accountCount={company?.contacts?.length ?? 0}
                                    account={
                                        company ? (
                                            <AccountMap company={company} contacts={company.contacts ?? []} selectedId={contactId} actions={actions} labels={statusLabels} onSelect={onContactSelect} />
                                        ) : null
                                    }
                                    onBadContact={contact ? () => handleBadContact() : undefined}
                                    onEditContact={contact ? startEditContact : undefined}
                                    onBlacklist={!activeExclusion && company ? () => setExcludeDialogOpen(true) : undefined}
                                    onAddContact={!contact && company ? () => setShowAddContact(true) : undefined}
                                    onNewCompany={!contact && canAddProspect ? () => setShowNewProspect(true) : undefined}
                                />
                                </>
                            )}
                        </div>
                    )}
                    {/* Messages: email (free or from a mission template, sent from the mission's mailbox) or SMS. */}
                    {docked && paneTab === "messages" && (
                        <div className={cn("space-y-4", messageKind === "sms" && "flex min-h-0 flex-1 flex-col")}>
                            <div className="flex items-center justify-between gap-3">
                                <p className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">Écrire à {contact ? displayName : company?.name}</p>
                                <SegmentedControl<"email" | "sms">
                                    ariaLabel="Type de message"
                                    size="sm"
                                    value={messageKind}
                                    onChange={setMessageKind}
                                    options={[
                                        { value: "email", label: "Email" },
                                        { value: "sms", label: "SMS" },
                                    ]}
                                />
                            </div>
                            {messageKind === "email" ? (
                                <EmailComposer
                                    key={shownKey}
                                    missionId={missionId}
                                    contactId={contactId}
                                    companyId={companyId}
                                    emails={composerEmails}
                                    onSent={(sent) => recordEmailSent(sent, "tab")}
                                    canSendAndNext={!!onValidateAndNext}
                                    callNote={newActionNote}
                                    draft={emailTabDraft}
                                    onDraftChange={setEmailTabDraft}
                                />
                            ) : (
                                // Mounted only while open (it polls for replies); fills the pane under the switch.
                                <SmsThread
                                    contactId={contactId}
                                    companyId={companyId}
                                    campaignId={activeCampaign?.id ?? null}
                                    firstName={contact?.firstName ?? null}
                                    className="-mx-5 min-h-0 flex-1"
                                />
                            )}
                        </div>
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
                                  companyEmail: company?.email ?? companyExtra(company?.customData, "email"),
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
                        setSaveError(null);
                        setAiUndo(null);
                        clearCallDraft(prospectKey);
                        setSaveAnnounce(`RDV enregistré pour ${contact ? displayName : company?.name ?? "ce prospect"}.`);
                        onActionRecorded?.();
                        queryClient.invalidateQueries({ queryKey: actionsQueryKey });
                        queryClient.invalidateQueries({ queryKey: ABSENT_RDV_ALERT_QUERY_KEY });
                        // Booked from « Valider et suivant »: the RDV is the save, so the pane
                        // moves on like any other result. Opened by hand: it stays here.
                        if (bookingAndNextRef.current && onValidateAndNext) {
                            bookingAndNextRef.current = false;
                            focusPaneOnNextRef.current = true;
                            onValidateAndNext();
                        }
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

/** ‹ 12 sur 87 › in the pane header: move through the queue without the list. */
function QueueNavControls({ nav }: { nav: { index: number; total: number; onPrev?: () => void; onNext?: () => void } }) {
    const btn =
        "grid size-9 place-items-center rounded-full border border-transparent bg-surface text-ink-2 shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] disabled:opacity-40 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none";
    return (
        <div className="flex items-center gap-1" role="group" aria-label="Parcourir la file">
            <button type="button" onClick={nav.onPrev} disabled={!nav.onPrev} className={btn} aria-label="Prospect précédent" aria-keyshortcuts="K">
                <ChevronLeft size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />
            </button>
            {nav.index >= 0 && (
                <span className="min-w-[68px] px-1 text-center text-[13px] text-ink-3 tabular-nums">
                    <span className="font-semibold text-ink">{nav.index + 1}</span> sur {nav.total}
                </span>
            )}
            <button type="button" onClick={nav.onNext} disabled={!nav.onNext} className={btn} aria-label="Prospect suivant" aria-keyshortcuts="J">
                <ChevronRight size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />
            </button>
        </div>
    );
}
