"use client";

import { useEffect, useId, useMemo, useRef, useState, useCallback } from "react";
import { Drawer, useToast } from "@/components/ui";
import { DateTimePicker } from "@/components/ui/DateTimePicker";
import {
    Loader2,
    Calendar,
    Mail,
    Phone,
    Building2,
    CheckCircle2,
    Copy,
    Video,
    MapPin,
    Clock,
    User,
    Check,
    CalendarCheck,
    ChevronDown,
    UserCheck,
    ExternalLink,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { getGoogleMapsUrl } from "@/lib/google-maps";
import { trackMeetingBooked } from "@/lib/openreplay/events";
import { isEmbeddableBookingUrl } from "@/lib/booking/links";
import { timeZoneNote } from "@/components/drawers/CallFlowBits";

/** Said when the client's calendar holds the slot but the CRM has no RDV yet. */
const SLOT_HELD_MESSAGE =
    "Le créneau est réservé dans l'agenda du client mais le RDV n'est pas encore enregistré ici. Ne le reprenez pas : cliquez sur Réessayer.";

// ============================================
// TYPES
// ============================================

export interface BookingContactInfo {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    phone?: string | null;
    title?: string | null;
    companyName?: string | null;
    companyEmail?: string | null;
    companyPhone?: string | null;
    linkedin?: string | null;
    website?: string | null;
}

export interface SdrBookingLink {
    label: string;
    url: string;
    durationMinutes: number;
}

export interface SdrContactEntry {
    value: string;
    label: string;
    isPrimary: boolean;
}

export interface SdrInterlocuteur {
    id: string;
    firstName: string;
    lastName: string;
    title?: string;
    department?: string;
    territory?: string;
    emails: SdrContactEntry[];
    phones: SdrContactEntry[];
    bookingLinks: SdrBookingLink[];
    notes?: string;
    isActive: boolean;
}

interface BookingDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    bookingUrl: string;
    contactId?: string;
    companyId?: string;
    contactName: string;
    contactInfo?: BookingContactInfo;
    rdvDate?: string;
    meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE";
    meetingCategory?: "EXPLORATOIRE" | "BESOIN";
    meetingAddress?: string;
    meetingJoinUrl?: string;
    meetingPhone?: string;
    onRdvDateChange?: (value: string) => void;
    onMeetingTypeChange?: (value: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | "") => void;
    onMeetingCategoryChange?: (value: "EXPLORATOIRE" | "BESOIN" | "") => void;
    onMeetingAddressChange?: (value: string) => void;
    onMeetingJoinUrlChange?: (value: string) => void;
    onMeetingPhoneChange?: (value: string) => void;
    /** Fired once the RDV is recorded. For a physical RDV the drawer first stays on
     *  its confirmation screen (address → Google Maps) and fires this when the SDR
     *  leaves it; the other formats fire it immediately. */
    onBookingSuccess?: (result: BookingSuccessResult) => void;
    /** What the SDR typed about the RDV — stored on the RDV instead of the calendar trace. */
    note?: string;
    /** The softphone call being qualified: its recording, transcript and summary follow the RDV. */
    telephonyCallId?: string | null;
    interlocuteurs?: SdrInterlocuteur[];
    /** Commercial that owns the current list (or the mission default). When set,
     *  the drawer pre-selects that commercial's calendar and folds the rest into a
     *  collapsible "Autres calendriers" fallback. */
    preferredInterlocuteurId?: string | null;
    /** All commercials sharing the list (primary first). Supersedes
     *  `preferredInterlocuteurId` when non-empty. */
    preferredInterlocuteurIds?: string[] | null;
}

/** Handed to `onBookingSuccess`: the RDV that was just recorded. */
export interface BookingSuccessResult {
    actionId?: string;
    rebookedAbsent?: boolean;
    /** A softphone call was attached: its audio and transcript reach the RDV on their own. */
    callLinked?: boolean;
}

/** The RDV as recorded. The confirmation screen reads this rather than the form,
 *  which controlling callers reset on success. */
interface ConfirmedBooking {
    result: BookingSuccessResult;
    rdvDate?: string;
    meetingType: "" | "VISIO" | "PHYSIQUE" | "TELEPHONIQUE";
    meetingAddress: string;
    meetingJoinUrl: string;
    meetingPhone: string;
    interlocuteurName?: string;
}

interface CalendarOption {
    id: string;
    label: string;
    sublabel?: string;
    url: string;
    interlocuteurId?: string;
    initials?: string;
    avatarColor?: string;
}

const AVATAR_COLORS = [
    "bg-primary-100 text-primary-700",
    "bg-rose-100 text-rose-700",
    "bg-emerald-100 text-emerald-700",
    "bg-amber-100 text-amber-700",
    "bg-accent-100 text-accent-700",
    "bg-cyan-100 text-cyan-700",
];

function hashStr(s: string) {
    return s.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
}

/**
 * Adds the embed flags each known provider needs to run inline and emit booking
 * events. Unknown providers are embedded as-is — the SDR can still fill the date
 * by hand, so an unrecognised tool degrades instead of breaking.
 */
function getEmbedBookingUrl(rawUrl: string): string {
    try {
        const url = new URL(rawUrl);
        const host = url.hostname.toLowerCase();

        if (host === "cal.com" || host.endsWith(".cal.com")) {
            url.searchParams.set("embed", "true");
        }
        if (host === "calendly.com" || host.endsWith(".calendly.com")) {
            url.searchParams.set("embed_domain", typeof window !== "undefined" ? window.location.hostname : "localhost");
            url.searchParams.set("embed_type", "Inline");
            url.searchParams.set("hide_gdpr_banner", "1");
        }
        if (host.endsWith("hubspot.com") && url.pathname.includes("/meetings")) {
            url.searchParams.set("embed", "true");
        }
        return url.toString();
    } catch {
        return rawUrl;
    }
}

// ── Typewriter hook
function useTypewriter(text: string, speed = 22, startDelay = 0) {
    const [displayed, setDisplayed] = useState("");
    const [done, setDone] = useState(false);

    useEffect(() => {
        setDisplayed("");
        setDone(false);
        if (!text) { setDone(true); return; }

        let i = 0;
        let timeout: ReturnType<typeof setTimeout>;

        const tick = () => {
            i++;
            setDisplayed(text.slice(0, i));
            if (i < text.length) {
                timeout = setTimeout(tick, speed);
            } else {
                setDone(true);
            }
        };

        const start = setTimeout(tick, startDelay);
        return () => { clearTimeout(start); clearTimeout(timeout); };
    }, [text, speed, startDelay]);

    return { displayed, done };
}

// ── Typewriter line component — renders char by char, then shows children after done
function TypewriterLine({
    text,
    speed = 22,
    delay = 0,
    className,
    afterDone,
}: {
    text: string;
    speed?: number;
    delay?: number;
    className?: string;
    afterDone?: React.ReactNode;
}) {
    const { displayed, done } = useTypewriter(text, speed, delay);
    return (
        <span className={className}>
            {displayed}
            {!done && (
                <span className="inline-block w-[1px] h-[0.85em] bg-current opacity-70 ml-[1px] animate-pulse align-middle" />
            )}
            {done && afterDone}
        </span>
    );
}

// ── Copy pill button
function CopyPill({ text, label }: { text: string; label: string }) {
    const { success } = useToast();
    const [copied, setCopied] = useState(false);
    return (
        <button
            type="button"
            onClick={() => {
                navigator.clipboard.writeText(text);
                success("Copié", `${label} dans le presse-papier`);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
            }}
            aria-label={copied ? `${label} copié` : `Copier ${label}`}
            title={`Copier ${label}`}
            className="ml-auto shrink-0 p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
            {copied ? <Check className="w-3 h-3 text-emerald-500" aria-hidden /> : <Copy className="w-3 h-3" aria-hidden />}
        </button>
    );
}

// ── Animated fade-in wrapper (appears after a delay)
function FadeIn({ delay = 0, children, className }: { delay?: number; children: React.ReactNode; className?: string }) {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setVisible(true), delay);
        return () => clearTimeout(t);
    }, [delay]);
    return (
        <div
            className={cn("transition-all duration-500", visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-1", className)}
        >
            {children}
        </div>
    );
}

// ── Format date for display
function formatRdvDate(iso: string): string {
    if (!iso) return "";
    try {
        return new Date(iso).toLocaleString("fr-FR", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    } catch {
        return iso;
    }
}

const MEETING_TYPE_LABELS: Record<string, { label: string; icon: React.ElementType; colorClass: string }> = {
    VISIO: { label: "Visio", icon: Video, colorClass: "text-primary-600" },
    PHYSIQUE: { label: "Physique", icon: MapPin, colorClass: "text-emerald-600" },
    TELEPHONIQUE: { label: "Téléphonique", icon: Phone, colorClass: "text-amber-600" },
};

const MEETING_CATEGORY_LABELS: Record<string, string> = {
    EXPLORATOIRE: "Exploratoire",
    BESOIN: "Analyse de besoin",
};

// ── Post-booking confirmation — a physical RDV waits here so the SDR can open its
// address in Google Maps before moving on.
function BookingConfirmation({
    booking,
    contactName,
    companyName,
    onContinue,
}: {
    booking: ConfirmedBooking;
    contactName: string;
    companyName?: string | null;
    onContinue: () => void;
}) {
    const typeInfo = booking.meetingType ? MEETING_TYPE_LABELS[booking.meetingType] : null;
    const TypeIcon = typeInfo?.icon;

    return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/60">
            <div className="max-w-md mx-auto px-6 py-10 flex flex-col items-center gap-5 text-center">
                <CheckCircle2 className="w-14 h-14 text-emerald-500" aria-hidden="true" />
                <div className="space-y-1">
                    <p className="text-lg font-semibold text-slate-900">RDV confirmé</p>
                    <p className="text-sm text-slate-500">
                        RDV avec {contactName}
                        {companyName ? ` (${companyName})` : ""} enregistré.
                    </p>
                </div>

                <div className="w-full rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 text-left text-sm text-slate-700">
                    <p className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-primary-400 shrink-0" aria-hidden="true" />
                        <span className="font-medium capitalize">
                            {booking.rdvDate ? formatRdvDate(booking.rdvDate) : "Date à confirmer"}
                        </span>
                    </p>
                    {typeInfo && TypeIcon && (
                        <p className={cn("flex items-center gap-2 font-medium", typeInfo.colorClass)}>
                            <TypeIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                            {typeInfo.label}
                            {booking.meetingJoinUrl && (
                                <a href={booking.meetingJoinUrl} target="_blank" rel="noopener noreferrer" className="ml-1 truncate font-normal underline underline-offset-2">
                                    {booking.meetingJoinUrl.replace(/^https?:\/\//, "")}
                                </a>
                            )}
                            {booking.meetingPhone && (
                                <span className="ml-1 font-normal text-slate-600">{booking.meetingPhone}</span>
                            )}
                        </p>
                    )}
                    {booking.interlocuteurName && (
                        <p className="flex items-center gap-2">
                            <UserCheck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                            {booking.interlocuteurName}
                        </p>
                    )}
                </div>

                {booking.meetingType === "PHYSIQUE" && booking.meetingAddress && (
                    <a
                        href={getGoogleMapsUrl(booking.meetingAddress)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group w-full flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                        <span className="w-10 h-10 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0">
                            <MapPin className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Lieu du RDV</span>
                            <span className="block mt-0.5 text-sm font-medium text-slate-900 break-words">{booking.meetingAddress}</span>
                            <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 underline-offset-2 group-hover:underline">
                                Ouvrir dans Google Maps
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                        </span>
                    </a>
                )}

                <button
                    type="button"
                    onClick={onContinue}
                    autoFocus
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold text-white bg-primary-600 hover:bg-primary-700 shadow-md hover:shadow-lg transition-all"
                >
                    Continuer
                </button>
            </div>
        </div>
    );
}

// ── Booking-event parsing ──────────────────────────────────────────────
// Clients use whatever booking tool they already own (Cal.com, Calendly, HubSpot
// Meetings, TidyCal, SavvyCal, Microsoft Bookings, in-house pages…). Each embeds a
// different postMessage shape — and several emit nothing at all — so detection is
// heuristic and the manual date field always stays available as a fallback.

/** Keys whose value is the slot start. */
const START_KEY_RE = /^(invitee_)?(start|starts?_?(time|at|date)|scheduled_?start|from|begin(s|ning)?)$/i;
/** Keys that plausibly hold the slot start, used only when no strong key matched. */
const WEAK_DATE_KEY_RE = /^(date|when|slot|datetime|date_?time|scheduled_?(at|time|for)|meeting_?(date|time)|booking_?(date|time)|appointment_?(date|time))$/i;
/** Keys that look date-ish but never mean "slot start". */
const REJECT_DATE_KEY_RE = /(^|_)(end|ends|created|updated|modified|expires?|cancel|deleted|booked_?at|paid|reminder|birth|timezone|tz)/i;

/** Accept only dates a real RDV could plausibly fall on (filters out createdAt, epoch 0, …). */
function toPlausibleRdvDate(value: unknown): Date | null {
    let d: Date | null = null;
    if (typeof value === "string") {
        const trimmed = value.trim();
        // Bare numeric strings are epoch timestamps, not parseable date strings
        if (/^\d{10}$/.test(trimmed)) d = new Date(Number(trimmed) * 1000);
        else if (/^\d{13}$/.test(trimmed)) d = new Date(Number(trimmed));
        else if (trimmed) d = new Date(trimmed);
    } else if (typeof value === "number" && Number.isFinite(value)) {
        d = value > 1e12 ? new Date(value) : new Date(value * 1000);
    }
    if (!d || Number.isNaN(d.getTime())) return null;

    // A booked slot is never in the past (a few minutes of clock drift aside): an older
    // date is a createdAt or similar, and the SDR enters the slot by hand instead.
    const now = Date.now();
    const notBefore = now - 5 * 60 * 1000;
    const twoYearsAhead = now + 2 * 365 * 24 * 3600 * 1000;
    if (d.getTime() < notBefore || d.getTime() > twoYearsAhead) return null;
    return d;
}

/**
 * Walk an arbitrary booking payload and return the slot start as an ISO string.
 * Provider-agnostic: scores keys rather than matching a fixed list of field paths.
 */
function extractDateFromEventData(eventData: unknown): string | null {
    // Object holder rather than a `let`: TypeScript keeps the initial narrowing for
    // primitives assigned only inside the closure below.
    const best: { score: number; date: Date | null } = { score: 0, date: null };
    const seen = new Set<unknown>();

    const walk = (node: unknown, depth: number) => {
        if (node == null || depth > 6 || typeof node !== "object" || seen.has(node)) return;
        seen.add(node);

        if (Array.isArray(node)) {
            node.forEach((item) => walk(item, depth + 1));
            return;
        }

        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
            if (value && typeof value === "object") {
                walk(value, depth + 1);
                continue;
            }
            if (REJECT_DATE_KEY_RE.test(key)) continue;

            const score = START_KEY_RE.test(key) ? 2 : WEAK_DATE_KEY_RE.test(key) ? 1 : 0;
            if (score === 0) continue;

            const date = toPlausibleRdvDate(value);
            if (!date) continue;
            // First match at the highest score wins — shallower fields are visited first
            if (!best.date || score > best.score) {
                best.score = score;
                best.date = date;
            }
        }
    };

    walk(eventData, 0);
    return best.date ? best.date.toISOString() : null;
}

/**
 * Whether a postMessage origin belongs to the booking tool we embedded — the host
 * itself or one of its subdomains, so a provider posting from `assets.<provider>`
 * still works. Deliberately excludes the parent domain: `embedHost.endsWith("." + host)`
 * would accept a bare `com`/`co.uk` origin.
 */
function isRelatedToBookingHost(origin: string, embedHost: string): boolean {
    if (!origin || !embedHost) return false;
    let host: string;
    try {
        const url = new URL(origin);
        if (url.protocol !== "https:" && url.protocol !== "http:") return false;
        host = url.hostname.toLowerCase();
    } catch {
        return false;
    }
    return host === embedHost || host.endsWith(`.${embedHost}`);
}

/** Message `type`/`event`/`action` values that mean "the slot is booked". */
const BOOKING_EVENT_RE =
    /(^|[.:_-])(book(ing)?[._-]?(success(ful)?|completed?|confirmed|created|done)|event[._-]?scheduled|(meeting|appointment)[._-]?(booked|scheduled|confirmed|created))([._-]|v\d|$)/i;

/**
 * Returns the booking payload when a postMessage from the embedded calendar means
 * "the slot is booked", otherwise null. Recognises the shapes we know
 * (Cal.com, Calendly, HubSpot) and falls back to a name heuristic for the rest.
 */
function getBookingEventPayload(message: unknown): unknown | null {
    if (!message || typeof message !== "object") return null;
    const m = message as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");

    // Calendly — `{ event: "calendly.event_scheduled", payload }`
    if (str(m.event) === "calendly.event_scheduled") return m.payload ?? m;

    // HubSpot Meetings — `{ meetingBookSucceeded: true, meetingsPayload }`
    if (m.meetingBookSucceeded === true) return m.meetingsPayload ?? m;

    // Cal.com embed SDK — `{ type: "bookingSuccessful" | "bookingSuccessfulV2", fullType, data }`
    const fullType = str(m.fullType);
    if (fullType.startsWith("CAL:booking")) return m.data ?? m;

    // Generic: any provider naming its event "booking succeeded"/"event scheduled"/…
    const names = [str(m.type), str(m.event), str(m.action), str(m.name), fullType];
    if (names.some((n) => n && BOOKING_EVENT_RE.test(n))) {
        return m.data ?? m.payload ?? m.detail ?? m;
    }

    return null;
}

// ============================================
// BOOKING DRAWER
// ============================================

export function BookingDrawer({
    isOpen,
    onClose,
    bookingUrl,
    contactId,
    companyId,
    contactName,
    contactInfo,
    rdvDate,
    meetingType,
    meetingCategory,
    meetingAddress,
    meetingJoinUrl,
    meetingPhone,
    onRdvDateChange,
    onMeetingTypeChange,
    onMeetingCategoryChange,
    onMeetingAddressChange,
    onMeetingJoinUrlChange,
    onMeetingPhoneChange,
    onBookingSuccess,
    note,
    telephonyCallId,
    interlocuteurs,
    preferredInterlocuteurId,
    preferredInterlocuteurIds,
}: BookingDrawerProps) {
    const { success, error: showError } = useToast();
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [confirmedBooking, setConfirmedBooking] = useState<ConfirmedBooking | null>(null);
    /** Guards against recording the same booking twice (duplicate embed events / manual confirm). */
    const bookingHandledRef = useRef(false);
    /** Calendar payload of a slot booked before the RDV address was filled in — the
     *  calendar won't send it again, so the manual confirm reuses it. */
    const pendingEventDataRef = useRef<unknown>(null);
    /** The client's calendar already holds the slot (an embed event came in). */
    const slotHeldRef = useRef(false);
    /** Why the last save failed, shown above « Confirmer le RDV » until it goes through. */
    const [saveFailure, setSaveFailure] = useState<string | null>(null);
    const [iframeLoading, setIframeLoading] = useState(true);
    const fieldId = useId();
    const zone = useMemo(() => timeZoneNote(), []);

    const [rdvDateLocal, setRdvDateLocal] = useState<string>(rdvDate ?? "");
    const [meetingTypeLocal, setMeetingTypeLocal] = useState<"" | "VISIO" | "PHYSIQUE" | "TELEPHONIQUE">(meetingType ?? "");
    const [meetingCategoryLocal, setMeetingCategoryLocal] = useState<"" | "EXPLORATOIRE" | "BESOIN">(meetingCategory ?? "");
    const [meetingAddressLocal, setMeetingAddressLocal] = useState<string>(meetingAddress ?? "");
    const [meetingJoinUrlLocal, setMeetingJoinUrlLocal] = useState<string>(meetingJoinUrl ?? "");
    const [meetingPhoneLocal, setMeetingPhoneLocal] = useState<string>(meetingPhone ?? "");

    // Calendar-synced state: date extracted from calendar postMessage (eliminates double-typing)
    const [calendarSyncedDate, setCalendarSyncedDate] = useState<string>("");
    const [showManualDate, setShowManualDate] = useState(false);

    // Typewriter trigger key — reset on open so animation replays
    const [twKey, setTwKey] = useState(0);

    const activeInterlocuteurs = (interlocuteurs || []).filter(
        i => i.isActive && i.bookingLinks.length > 0
    );

    const bookingOptions: CalendarOption[] = [];
    if (bookingUrl?.trim()) {
        bookingOptions.push({
            id: "general",
            label: "Calendrier général",
            sublabel: "Lien de réservation client",
            url: bookingUrl,
            initials: "CG",
            avatarColor: "bg-slate-100 text-slate-600",
        });
    }
    activeInterlocuteurs.forEach((interl) => {
        const color = AVATAR_COLORS[hashStr(interl.id) % AVATAR_COLORS.length];
        const initials = `${interl.firstName[0]}${interl.lastName[0]}`.toUpperCase();
        interl.bookingLinks.forEach((bl, idx) => {
            bookingOptions.push({
                id: `${interl.id}-${idx}`,
                label: `${interl.firstName} ${interl.lastName}`,
                sublabel: `${bl.label}, ${bl.durationMinutes} min`,
                url: bl.url,
                interlocuteurId: interl.id,
                initials,
                avatarColor: color,
            });
        });
    });

    // "Base de données par commercial": split the calendars into the preferred
    // commercial (list owner / mission default) and the rest, so the SDR lands on
    // the right calendar and the others stay one click away as a fallback.
    // A list can be shared by several commercials: all of them are "preferred",
    // in list order (primary first).
    const preferredIds = preferredInterlocuteurIds?.length
        ? preferredInterlocuteurIds
        : preferredInterlocuteurId ? [preferredInterlocuteurId] : [];
    const preferredOptions = preferredIds.flatMap((pid) =>
        bookingOptions.filter((o) => o.interlocuteurId === pid)
    );
    const hasPreferred = preferredOptions.length > 0;
    const otherOptions = hasPreferred
        ? bookingOptions.filter((o) => !o.interlocuteurId || !preferredIds.includes(o.interlocuteurId))
        : bookingOptions;
    const preferredCommercialCount = new Set(preferredOptions.map((o) => o.interlocuteurId)).size;

    const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
    const [showOtherCalendars, setShowOtherCalendars] = useState(false);
    const selectedOption = bookingOptions.find(o => o.id === selectedOptionId) || bookingOptions[0] || null;
    const embedUrl = selectedOption ? getEmbedBookingUrl(selectedOption.url) : "";
    const embedHost = useMemo(() => {
        if (!embedUrl) return "";
        try { return new URL(embedUrl).hostname.toLowerCase(); } catch { return ""; }
    }, [embedUrl]);
    const embeddable = isEmbeddableBookingUrl(embedUrl);
    /** Belt-and-suspenders for providers we don't yet know block framing: if the
     *  iframe hasn't fired onLoad after a few seconds (silently dropped by CSP or
     *  the provider's own frame-ancestors header), stop spinning forever and offer
     *  the same "open in a new tab" fallback. */
    const [iframeTimedOut, setIframeTimedOut] = useState(false);
    useEffect(() => {
        if (!embeddable || !iframeLoading) return;
        setIframeTimedOut(false);
        const timer = setTimeout(() => setIframeTimedOut(true), 7000);
        return () => clearTimeout(timer);
    }, [embeddable, iframeLoading, embedUrl]);
    const showEmbedFallback = !embeddable || iframeTimedOut;

    useEffect(() => {
        if (!isOpen) return;
        setConfirmedBooking(null);
        setIsProcessing(false);
        setIframeLoading(true);
        setIframeTimedOut(false);
        // Land on the preferred commercial's calendar when the list is owned by one.
        setSelectedOptionId(preferredOptions[0]?.id ?? bookingOptions[0]?.id ?? null);
        setShowOtherCalendars(false);
        setTwKey(k => k + 1); // restart typewriter

        setRdvDateLocal(rdvDate ?? "");
        setMeetingTypeLocal(meetingType ?? "");
        setMeetingCategoryLocal(meetingCategory ?? "");
        setMeetingAddressLocal(meetingAddress ?? "");
        setMeetingJoinUrlLocal(meetingJoinUrl ?? "");
        setMeetingPhoneLocal(meetingPhone ?? "");
        setCalendarSyncedDate("");
        setShowManualDate(false);
        bookingHandledRef.current = false;
        pendingEventDataRef.current = null;
        slotHeldRef.current = false;
        setSaveFailure(null);
    }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    const effectiveRdvDate = onRdvDateChange ? (rdvDate ?? "") : rdvDateLocal;
    const effectiveMeetingType = onMeetingTypeChange ? (meetingType ?? "") : meetingTypeLocal;
    const effectiveMeetingCategory = onMeetingCategoryChange ? (meetingCategory ?? "") : meetingCategoryLocal;
    const effectiveMeetingAddress = onMeetingAddressChange ? (meetingAddress ?? "") : meetingAddressLocal;
    const effectiveMeetingJoinUrl = onMeetingJoinUrlChange ? (meetingJoinUrl ?? "") : meetingJoinUrlLocal;
    const effectiveMeetingPhone = onMeetingPhoneChange ? (meetingPhone ?? "") : meetingPhoneLocal;

    const setEffectiveRdvDate = (v: string) => { onRdvDateChange?.(v); if (!onRdvDateChange) setRdvDateLocal(v); };
    const setEffectiveMeetingType = (v: "" | "VISIO" | "PHYSIQUE" | "TELEPHONIQUE") => { onMeetingTypeChange?.(v); if (!onMeetingTypeChange) setMeetingTypeLocal(v); };
    const setEffectiveMeetingCategory = (v: "" | "EXPLORATOIRE" | "BESOIN") => { onMeetingCategoryChange?.(v); if (!onMeetingCategoryChange) setMeetingCategoryLocal(v); };
    const setEffectiveMeetingAddress = (v: string) => { onMeetingAddressChange?.(v); if (!onMeetingAddressChange) setMeetingAddressLocal(v); };
    const setEffectiveMeetingJoinUrl = (v: string) => { onMeetingJoinUrlChange?.(v); if (!onMeetingJoinUrlChange) setMeetingJoinUrlLocal(v); };
    const setEffectiveMeetingPhone = (v: string) => { onMeetingPhoneChange?.(v); if (!onMeetingPhoneChange) setMeetingPhoneLocal(v); };

    // Auto-fill phone from contact info when TELEPHONIQUE is selected (avoids re-typing known data)
    useEffect(() => {
        if (effectiveMeetingType === "TELEPHONIQUE" && !effectiveMeetingPhone && contactInfo?.phone) {
            setEffectiveMeetingPhone(contactInfo.phone);
        }
    }, [effectiveMeetingType]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSelectCalendar = useCallback((id: string) => {
        if (id === selectedOptionId) return;
        setIframeLoading(true);
        setIframeTimedOut(false);
        setSelectedOptionId(id);
    }, [selectedOptionId]);

    const renderOption = (opt: CalendarOption) => (
        <button
            key={opt.id}
            type="button"
            onClick={() => handleSelectCalendar(opt.id)}
            aria-pressed={selectedOptionId === opt.id}
            aria-label={opt.sublabel ? `${opt.label}, ${opt.sublabel}` : opt.label}
            className={cn(
                "inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-medium transition-all",
                selectedOptionId === opt.id
                    ? "bg-primary-600 border-primary-600 text-white shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:border-primary-300 hover:bg-primary-50/50"
            )}
        >
            <span className={cn(
                "w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0",
                selectedOptionId === opt.id ? "bg-white/20" : opt.avatarColor ?? "bg-slate-100 text-slate-600"
            )}>
                {opt.initials ?? "?"}
            </span>
            <span className="text-left">
                <span className="block truncate max-w-[140px]">{opt.label}</span>
                {opt.sublabel && (
                    <span className="block text-xs opacity-80 truncate max-w-[140px]">{opt.sublabel}</span>
                )}
            </span>
        </button>
    );

    /**
     * Saves the RDV. A physical RDV then stays on the confirmation screen so the SDR
     * can open its address in Google Maps — `onBookingSuccess` waits until they leave
     * it. The other formats hand back to the caller straight away.
     */
    const recordBooking = useCallback(async (eventData: unknown, rdvDateValue: string) => {
        // Kept until the RDV is saved: the calendar will not send the slot again, so a
        // retry (« Confirmer le RDV ») resends this payload.
        pendingEventDataRef.current = eventData;
        /** The save did not go through: keep everything, say what to do. */
        const fail = (title: string, message: string) => {
            bookingHandledRef.current = false;
            const text = slotHeldRef.current ? SLOT_HELD_MESSAGE : message;
            setSaveFailure(text);
            showError(title, text);
        };
        if (rdvDateValue && new Date(rdvDateValue).getTime() < Date.now() - 5 * 60 * 1000) {
            fail("Date passée", "Cette date est déjà passée. Choisissez la date à venir du RDV.");
            return;
        }
        // Send only the detail that matches the chosen format: each field keeps its
        // value when the SDR switches type.
        const address = effectiveMeetingType === "PHYSIQUE" ? effectiveMeetingAddress.trim() : "";
        const joinUrl = effectiveMeetingType === "VISIO" ? effectiveMeetingJoinUrl.trim() : "";
        const phone = effectiveMeetingType === "TELEPHONIQUE" ? effectiveMeetingPhone.trim() : "";
        const isoRdvDate = rdvDateValue ? new Date(rdvDateValue).toISOString() : undefined;
        const interlocuteurName = selectedOption?.interlocuteurId ? selectedOption.label : undefined;

        setIsProcessing(true);
        setSaveFailure(null);
        try {
            let res: Response;
            try {
                res = await fetch("/api/actions/booking-success", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        ...(contactId && { contactId }),
                        ...(companyId && !contactId && { companyId }),
                        eventData,
                        rdvDate: isoRdvDate,
                        ...(effectiveMeetingType && { meetingType: effectiveMeetingType }),
                        ...(effectiveMeetingCategory && { meetingCategory: effectiveMeetingCategory }),
                        ...(address && { meetingAddress: address }),
                        ...(joinUrl && { meetingJoinUrl: joinUrl }),
                        ...(phone && { meetingPhone: phone }),
                        ...(selectedOption?.interlocuteurId && { interlocuteurId: selectedOption.interlocuteurId }),
                        ...(interlocuteurName && { interlocuteurName }),
                        ...(note?.trim() && { note: note.trim() }),
                        ...(telephonyCallId && { telephonyCallId }),
                    }),
                });
            } catch {
                fail("RDV non enregistré", "Pas de connexion. Rien n'est perdu : réessayez dans un instant.");
                return;
            }
            const json = await res.json().catch(() => null);
            if (!json?.success) {
                fail(
                    "RDV non enregistré",
                    json?.error && /[à-ÿ]/i.test(json.error)
                        ? `${json.error} Corrigez, puis cliquez sur Réessayer.`
                        : "L'enregistrement a échoué. Réessayez, ou prévenez votre manager si cela continue.",
                );
                return;
            }

            bookingHandledRef.current = true;
            pendingEventDataRef.current = null;
            slotHeldRef.current = false;
            const result: BookingSuccessResult = {
                actionId: json.data?.actionId,
                rebookedAbsent: Boolean(json.data?.rebookedAbsent),
                callLinked: Boolean(json.data?.callLinked),
            };
            setConfirmedBooking({
                result,
                rdvDate: isoRdvDate,
                meetingType: effectiveMeetingType,
                meetingAddress: address,
                meetingJoinUrl: joinUrl,
                meetingPhone: phone,
                interlocuteurName,
            });
            if (json.data?.rebookedAbsent) {
                success("RDV replanifié", `L'absence de ${contactName} est levée : le RDV repasse « À venir »`);
            } else {
                success(
                    "RDV confirmé",
                    result.callLinked
                        ? `RDV avec ${contactName} enregistré. L'appel (audio, transcription, fiche) y est rattaché.`
                        : `Le RDV avec ${contactName} est enregistré.`,
                );
            }
            trackMeetingBooked({
                leadId: contactId || companyId || "",
                companyName: contactInfo?.companyName || undefined,
                contactName: contactName,
                scheduledAt: isoRdvDate,
            });
            if (effectiveMeetingType !== "PHYSIQUE") {
                onBookingSuccess?.(result);
                setTimeout(onClose, 1800);
            }
        } catch (err) {
            console.error("Failed to process booking:", err);
            fail("RDV non enregistré", "L'enregistrement a échoué. Réessayez, ou prévenez votre manager si cela continue.");
        } finally {
            setIsProcessing(false);
        }
    }, [contactId, companyId, contactName, contactInfo?.companyName, effectiveMeetingType, effectiveMeetingCategory, effectiveMeetingAddress, effectiveMeetingJoinUrl, effectiveMeetingPhone, selectedOption, note, telephonyCallId, onBookingSuccess, onClose, success, showError]);

    // Listen for booking completion postMessage
    useEffect(() => {
        if (!isOpen) return;
        const handleMessage = async (event: MessageEvent) => {
            // Trust the frame we embedded rather than a hardcoded provider allowlist:
            // clients bring their own booking tool, and several redirect the iframe to a
            // second origin mid-flow or post from a nested frame of their own.
            const isFromBookingFrame =
                !!iframeRef.current?.contentWindow && event.source === iframeRef.current.contentWindow;
            const isAllowed =
                isFromBookingFrame ||
                event.origin === window.location.origin ||
                isRelatedToBookingHost(event.origin, embedHost);
            if (!isAllowed) return;

            const bookingPayload = getBookingEventPayload(event.data);
            if (!bookingPayload) return;
            // Cal.com fires both `bookingSuccessful` and `bookingSuccessfulV2` for the same
            // booking — record the action only once.
            if (bookingHandledRef.current) return;
            bookingHandledRef.current = true;
            slotHeldRef.current = true;
            pendingEventDataRef.current = bookingPayload;

            // Auto-extract date from calendar event → eliminates manual DateTimePicker entry
            const extractedDate = extractDateFromEventData(bookingPayload);
            if (extractedDate) {
                setCalendarSyncedDate(extractedDate);
                setEffectiveRdvDate(extractedDate);
            }

            if (effectiveMeetingType === "PHYSIQUE" && !effectiveMeetingAddress.trim()) {
                pendingEventDataRef.current = bookingPayload;
                bookingHandledRef.current = false;
                setSaveFailure("Le créneau est réservé dans l'agenda du client. Renseignez l'adresse du RDV, puis cliquez sur « Confirmer le RDV ».");
                showError("Adresse requise", "Créneau reçu. Renseignez l'adresse du RDV, puis cliquez sur « Confirmer le RDV ».");
                return;
            }
            // Use extracted date immediately (state hasn't flushed yet)
            await recordBooking(bookingPayload, extractedDate || effectiveRdvDate);
        };

        window.addEventListener("message", handleMessage);
        return () => window.removeEventListener("message", handleMessage);
    }, [isOpen, embedHost, effectiveRdvDate, effectiveMeetingType, effectiveMeetingAddress, recordBooking, showError]);

    const handleConfirmRdv = useCallback(async () => {
        if (bookingHandledRef.current) return;
        if (!effectiveRdvDate) {
            showError("Date requise", "Renseignez la date et l'heure du RDV.");
            return;
        }
        if (new Date(effectiveRdvDate).getTime() < Date.now() - 5 * 60 * 1000) {
            showError("Date passée", "Cette date est déjà passée. Choisissez la date à venir du RDV.");
            return;
        }
        if (effectiveMeetingType === "PHYSIQUE" && !effectiveMeetingAddress.trim()) {
            showError("Adresse requise", "Veuillez renseigner une adresse pour un RDV physique.");
            return;
        }
        bookingHandledRef.current = true;
        await recordBooking(pendingEventDataRef.current ?? {}, effectiveRdvDate);
    }, [effectiveRdvDate, effectiveMeetingType, effectiveMeetingAddress, recordBooking, showError]);

    /** Leaves the physical-RDV confirmation and hands back to the caller. */
    const finishBooking = useCallback(() => {
        onBookingSuccess?.(confirmedBooking?.result ?? {});
        onClose();
    }, [onBookingSuccess, onClose, confirmedBooking]);

    if (!isOpen) return null;

    // Build display name for typewriter
    const displayName = contactInfo?.firstName || contactInfo?.lastName
        ? `${contactInfo?.firstName ?? ""} ${contactInfo?.lastName ?? ""}`.trim()
        : contactName;

    const MeetingTypeIcon = effectiveMeetingType ? MEETING_TYPE_LABELS[effectiveMeetingType]?.icon : null;
    const confirmDisabled =
        isProcessing ||
        !effectiveRdvDate ||
        (effectiveMeetingType === "PHYSIQUE" && !effectiveMeetingAddress.trim());
    // A physical RDV holds `onBookingSuccess` until the SDR leaves its confirmation.
    const handleDismiss = confirmedBooking?.meetingType === "PHYSIQUE" ? finishBooking : onClose;

    return (
        <Drawer
            isOpen
            onClose={handleDismiss}
            size="full"
            className="max-w-[1440px]"
            title="Planifier un RDV"
            description={[contactName, contactInfo?.companyName].filter(Boolean).join(", ")}
            ariaLabel={`Planifier un RDV avec ${contactName}`}
            headerLeft={<CalendarCheck className="size-4 text-ink-3" aria-hidden />}
            bodyClassName="flex flex-col p-0 lg:overflow-hidden"
            portal
        >
                    {confirmedBooking && (
                        <BookingConfirmation
                            booking={confirmedBooking}
                            contactName={contactName}
                            companyName={contactInfo?.companyName}
                            onContinue={handleDismiss}
                        />
                    )}

                    <div className={cn("grid min-h-0 flex-1 grid-cols-1 content-start overflow-y-auto lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:content-stretch lg:overflow-hidden", confirmedBooking && "hidden")}>
                        {/* ── LEFT PANEL ── */}
                        <div className="flex min-w-0 flex-col gap-4 p-4 lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-slate-200">

                            {/* ── Contact card with typewriter ── */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2 text-xs text-slate-700">
                                <div className="flex items-start gap-2">
                                    <div className="mt-0.5 shrink-0">
                                        <User className="w-4 h-4 text-slate-400" />
                                    </div>
                                    <div className="space-y-0.5 min-w-0">
                                        {/* Typewriter on name */}
                                        <p className="font-semibold text-slate-900 text-sm">
                                            <TypewriterLine key={`name-${twKey}`} text={displayName} speed={20} delay={80} />
                                        </p>
                                        {/* Title fades in after name */}
                                        {contactInfo?.title && (
                                            <FadeIn delay={displayName.length * 20 + 200}>
                                                <p className="text-[11px] text-slate-500">{contactInfo.title}</p>
                                            </FadeIn>
                                        )}
                                        {/* Email */}
                                        {contactInfo?.email && (
                                            <FadeIn delay={displayName.length * 20 + 320}>
                                                <p className="flex items-center gap-1">
                                                    <Mail className="w-3 h-3 text-primary-500 shrink-0" />
                                                    <a href={`mailto:${contactInfo.email}`} className="truncate hover:text-primary-600">
                                                        {contactInfo.email}
                                                    </a>
                                                    <CopyPill text={contactInfo.email} label="email" />
                                                </p>
                                            </FadeIn>
                                        )}
                                        {/* Phone */}
                                        {contactInfo?.phone && (
                                            <FadeIn delay={displayName.length * 20 + 440}>
                                                <p className="flex items-center gap-1">
                                                    <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                                                    <a href={`tel:${contactInfo.phone}`} className="truncate hover:text-emerald-600">
                                                        {contactInfo.phone}
                                                    </a>
                                                    <CopyPill text={contactInfo.phone} label="téléphone" />
                                                </p>
                                            </FadeIn>
                                        )}
                                    </div>
                                </div>

                                {/* Company section */}
                                {contactInfo?.companyName && (
                                    <FadeIn delay={displayName.length * 20 + 560}>
                                        <div className="pt-2 border-t border-slate-200/70 space-y-0.5">
                                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                                                <Building2 className="w-3 h-3 text-slate-400" />
                                                Société
                                            </div>
                                            <p className="text-sm font-semibold text-slate-900">{contactInfo.companyName}</p>
                                            {contactInfo.companyEmail && (
                                                <p className="flex items-center gap-1">
                                                    <Mail className="w-3 h-3 text-primary-500 shrink-0" />
                                                    <a href={`mailto:${contactInfo.companyEmail}`} className="truncate hover:text-primary-600">
                                                        {contactInfo.companyEmail}
                                                    </a>
                                                    <CopyPill text={contactInfo.companyEmail} label="email société" />
                                                </p>
                                            )}
                                            {contactInfo.companyPhone && (
                                                <p className="flex items-center gap-1">
                                                    <Phone className="w-3 h-3 text-emerald-500 shrink-0" />
                                                    <a href={`tel:${contactInfo.companyPhone}`} className="truncate hover:text-emerald-600">
                                                        {contactInfo.companyPhone}
                                                    </a>
                                                    <CopyPill text={contactInfo.companyPhone} label="téléphone société" />
                                                </p>
                                            )}
                                        </div>
                                    </FadeIn>
                                )}

                                {/* ── Live RDV summary — updates as user fills form ── */}
                                {(effectiveRdvDate || effectiveMeetingType || effectiveMeetingCategory) && (
                                    <div className="pt-2 border-t border-primary-100 space-y-1.5 mt-1">
                                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary-500 uppercase tracking-wide">
                                            <Calendar className="w-3 h-3" />
                                            Récapitulatif RDV
                                        </div>

                                        {/* Date */}
                                        {effectiveRdvDate && (
                                            <p className="flex items-center gap-1.5 text-[11px] text-slate-700">
                                                <Clock className="w-3 h-3 text-primary-400 shrink-0" />
                                                <span className="font-medium capitalize">{formatRdvDate(effectiveRdvDate)}</span>
                                            </p>
                                        )}

                                        {/* Type */}
                                        {effectiveMeetingType && MeetingTypeIcon && (
                                            <p className={cn("flex items-center gap-1.5 text-[11px] font-medium", MEETING_TYPE_LABELS[effectiveMeetingType]?.colorClass)}>
                                                <MeetingTypeIcon className="w-3 h-3 shrink-0" />
                                                {MEETING_TYPE_LABELS[effectiveMeetingType]?.label}
                                                {/* Show detail for each type */}
                                                {effectiveMeetingType === "VISIO" && effectiveMeetingJoinUrl && (
                                                    <a href={effectiveMeetingJoinUrl} target="_blank" rel="noopener noreferrer" className="ml-1 truncate max-w-[120px] underline underline-offset-2">
                                                        {effectiveMeetingJoinUrl.replace(/^https?:\/\//, "").slice(0, 28)}…
                                                    </a>
                                                )}
                                                {effectiveMeetingType === "PHYSIQUE" && effectiveMeetingAddress.trim() && (
                                                    <a
                                                        href={getGoogleMapsUrl(effectiveMeetingAddress)}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        title="Ouvrir dans Google Maps"
                                                        className="ml-1 truncate max-w-[140px] text-slate-600 font-normal underline underline-offset-2 hover:text-emerald-700"
                                                    >
                                                        {effectiveMeetingAddress}
                                                    </a>
                                                )}
                                                {effectiveMeetingType === "TELEPHONIQUE" && effectiveMeetingPhone && (
                                                    <span className="ml-1 text-slate-600 font-normal">{effectiveMeetingPhone}</span>
                                                )}
                                            </p>
                                        )}

                                        {/* Category */}
                                        {effectiveMeetingCategory && (
                                            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                                <span className="w-1.5 h-1.5 rounded-full bg-primary-400 inline-block shrink-0" />
                                                {MEETING_CATEGORY_LABELS[effectiveMeetingCategory]}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* ── Form: date + type + detail + category ── */}
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest">
                                Détails du RDV
                            </p>

                            {/* Date: auto-synced from calendar, or manual fallback */}
                            {calendarSyncedDate && !showManualDate ? (
                                <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                    <span className="text-emerald-800 font-medium capitalize">
                                        {formatRdvDate(calendarSyncedDate)}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setShowManualDate(true)}
                                        className="ml-auto text-[11px] text-emerald-600 hover:text-emerald-800 underline underline-offset-2 whitespace-nowrap"
                                    >
                                        Modifier
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-1">
                                    <DateTimePicker
                                        label={`Date et heure du RDV (${zone})`}
                                        value={effectiveRdvDate}
                                        onChange={setEffectiveRdvDate}
                                        placeholder="Choisir date et heure…"
                                        triggerClassName="border-slate-200 focus:ring-primary-400/30 focus:border-primary-400 bg-white"
                                    />
                                    <p className="text-[11px] text-slate-400">
                                        Se remplit automatiquement si l&apos;outil de réservation du client transmet le créneau.
                                    </p>
                                </div>
                            )}

                            <div className="space-y-2 text-xs text-slate-600">
                                <p className="font-semibold" id={`${fieldId}-type`}>Type de RDV</p>
                                <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${fieldId}-type`}>
                                    {(["VISIO", "PHYSIQUE", "TELEPHONIQUE"] as const).map((type) => (
                                        <button
                                            key={type}
                                            type="button"
                                            aria-pressed={effectiveMeetingType === type}
                                            onClick={() => setEffectiveMeetingType(effectiveMeetingType === type ? "" : type)}
                                            className={cn(
                                                "px-3 py-1.5 rounded-full border text-xs font-semibold transition-all",
                                                effectiveMeetingType === type
                                                    ? "bg-primary-50 border-primary-400 text-primary-700"
                                                    : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                                            )}
                                        >
                                            {type === "VISIO" ? "Visio" : type === "PHYSIQUE" ? "Physique" : "Téléphonique"}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {effectiveMeetingType === "PHYSIQUE" && (
                                <div className="space-y-1 text-xs">
                                    <label htmlFor={`${fieldId}-address`} className="font-semibold text-slate-700">
                                        Adresse du RDV <span className="text-red-500" aria-hidden>*</span>
                                        <span className="sr-only"> (obligatoire)</span>
                                    </label>
                                    <input
                                        id={`${fieldId}-address`}
                                        required
                                        value={effectiveMeetingAddress}
                                        onChange={(e) => setEffectiveMeetingAddress(e.target.value)}
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400/30 focus:border-emerald-400"
                                        placeholder="Adresse communiquée par le client / commercial"
                                    />
                                    {effectiveMeetingAddress.trim() && (
                                        <a
                                            href={getGoogleMapsUrl(effectiveMeetingAddress)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:text-emerald-700 hover:underline underline-offset-2"
                                        >
                                            <MapPin className="w-3 h-3" aria-hidden="true" />
                                            Vérifier sur Google Maps
                                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                        </a>
                                    )}
                                </div>
                            )}

                            {effectiveMeetingType === "VISIO" && (
                                <div className="space-y-1 text-xs">
                                    <label htmlFor={`${fieldId}-join`} className="font-semibold text-slate-700">
                                        Lien de connexion <span className="text-slate-500 font-normal">(repris du calendrier quand il le donne)</span>
                                    </label>
                                    <input
                                        id={`${fieldId}-join`}
                                        type="url"
                                        value={effectiveMeetingJoinUrl}
                                        onChange={(e) => setEffectiveMeetingJoinUrl(e.target.value)}
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30 focus:border-primary-400"
                                        placeholder="https://…"
                                    />
                                </div>
                            )}

                            {effectiveMeetingType === "TELEPHONIQUE" && (
                                <div className="space-y-1 text-xs">
                                    <label htmlFor={`${fieldId}-phone`} className="font-semibold text-slate-700">
                                        Numéro à appeler <span className="text-slate-500 font-normal">(facultatif)</span>
                                    </label>
                                    <input
                                        id={`${fieldId}-phone`}
                                        type="tel"
                                        value={effectiveMeetingPhone}
                                        onChange={(e) => setEffectiveMeetingPhone(e.target.value)}
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/30 focus:border-amber-400"
                                        placeholder={contactInfo?.phone ?? "Numéro du contact"}
                                    />
                                </div>
                            )}

                            <div className="space-y-1 text-xs">
                                <p className="font-semibold text-slate-700" id={`${fieldId}-cat`}>Catégorie</p>
                                <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${fieldId}-cat`}>
                                    {(["EXPLORATOIRE", "BESOIN"] as const).map((cat) => (
                                        <button
                                            key={cat}
                                            type="button"
                                            aria-pressed={effectiveMeetingCategory === cat}
                                            onClick={() => setEffectiveMeetingCategory(effectiveMeetingCategory === cat ? "" : cat)}
                                            className={cn(
                                                "px-3 py-1.5 rounded-full border text-xs font-semibold transition-all",
                                                effectiveMeetingCategory === cat
                                                    ? "bg-primary-50 border-primary-400 text-primary-700"
                                                    : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                                            )}
                                        >
                                            {MEETING_CATEGORY_LABELS[cat]}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Confirm button */}
                            <div className="mt-auto pt-4 border-t border-slate-200">
                                {saveFailure && (
                                    <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2.5 text-[13px] font-medium text-danger-ink">
                                        {saveFailure}
                                    </p>
                                )}
                                <button
                                    type="button"
                                    onClick={handleConfirmRdv}
                                    disabled={confirmDisabled}
                                    className={cn(
                                        "w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold text-white transition-all",
                                        confirmDisabled
                                            ? "bg-primary-300 cursor-not-allowed"
                                            : "bg-primary-600 hover:bg-primary-700 shadow-md hover:shadow-lg"
                                    )}
                                >
                                    {isProcessing ? (
                                        <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />Enregistrement…</>
                                    ) : (
                                        <><CheckCircle2 className="w-4 h-4" aria-hidden="true" />{saveFailure && slotHeldRef.current ? "Réessayer" : "Confirmer le RDV"}</>
                                    )}
                                </button>
                                {!effectiveRdvDate ? (
                                    <p className="text-[11px] text-amber-600 mt-2 text-center">
                                        Renseignez la date du RDV : sans elle, il resterait « à confirmer ».
                                    </p>
                                ) : (
                                    <p className="text-[11px] text-slate-400 mt-2 text-center">
                                        Date du RDV : <span className="font-medium capitalize text-slate-600">{formatRdvDate(effectiveRdvDate)}</span>
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* ── RIGHT PANEL: calendar selector + iframe ── */}
                        <div className={cn("relative flex min-w-0 flex-col bg-white lg:min-h-0", selectedOption ? "min-h-[420px]" : "min-h-40")}>
                            {!selectedOption ? (
                                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-50">
                                    <Calendar className="w-8 h-8 text-slate-300" />
                                    <p className="text-sm font-semibold text-slate-600">Pas de calendrier pour ce client</p>
                                    <p className="max-w-xs text-center text-xs text-slate-500">
                                        Renseignez la date, l&apos;heure et le type du RDV à gauche, puis « Confirmer le RDV » : il est enregistré dans le CRM.
                                    </p>
                                </div>
                            ) : (
                                <>
                                    {bookingOptions.length > 1 && (
                                        <div className="flex-shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50/80">
                                            {hasPreferred ? (
                                                <>
                                                    <p className="text-xs font-semibold text-primary-600 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                                                        <UserCheck className="w-3.5 h-3.5" />
                                                        {preferredCommercialCount > 1 ? "Commerciaux de cette base" : "Commercial de cette base"}
                                                    </p>
                                                    <div className="flex flex-wrap gap-2">
                                                        {preferredOptions.map(renderOption)}
                                                    </div>
                                                    {otherOptions.length > 0 && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowOtherCalendars((v) => !v)}
                                                                aria-expanded={showOtherCalendars}
                                                                className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 transition-colors"
                                                            >
                                                                <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showOtherCalendars && "rotate-180")} />
                                                                {showOtherCalendars
                                                                    ? "Masquer les autres calendriers"
                                                                    : `Autres calendriers (${otherOptions.length})`}
                                                            </button>
                                                            {showOtherCalendars && (
                                                                <div className="flex flex-wrap gap-2 mt-2">
                                                                    {otherOptions.map(renderOption)}
                                                                </div>
                                                            )}
                                                        </>
                                                    )}
                                                </>
                                            ) : (
                                                <>
                                                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                                        Choisir un commercial / calendrier
                                                    </p>
                                                    <div className="flex flex-wrap gap-2">
                                                        {bookingOptions.map(renderOption)}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    <div className="flex-1 min-h-0 relative">
                                        {showEmbedFallback ? (
                                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
                                                <span className="w-12 h-12 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center">
                                                    <Calendar className="w-6 h-6" aria-hidden="true" />
                                                </span>
                                                <div>
                                                    <p className="text-sm font-semibold text-slate-700">Ce calendrier ne peut pas s&apos;afficher ici</p>
                                                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                                                        Ouvrez-le dans un nouvel onglet pour réserver le créneau, puis revenez renseigner la date ci-contre.
                                                    </p>
                                                </div>
                                                <a
                                                    href={selectedOption.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold px-4 py-2.5 shadow-md hover:shadow-lg transition-all"
                                                >
                                                    Ouvrir dans un nouvel onglet
                                                    <ExternalLink className="w-4 h-4" aria-hidden="true" />
                                                </a>
                                            </div>
                                        ) : (
                                            <>
                                                {iframeLoading && !isProcessing && (
                                                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white z-10">
                                                        <Loader2 className="w-7 h-7 text-primary-500 animate-spin" />
                                                        <p className="text-sm text-slate-500">Chargement du calendrier…</p>
                                                    </div>
                                                )}
                                                <iframe
                                                    ref={iframeRef}
                                                    src={embedUrl}
                                                    key={selectedOption.id}
                                                    onLoad={() => setIframeLoading(false)}
                                                    className="w-full h-full min-h-[320px] border-0"
                                                    title={selectedOption.label}
                                                    allow="camera; microphone; geolocation"
                                                />
                                            </>
                                        )}
                                        {isProcessing && (
                                            <div className="absolute inset-0 bg-white/95 z-20 flex flex-col items-center justify-center gap-3">
                                                <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
                                                <p className="text-sm font-medium text-slate-700">Enregistrement du RDV…</p>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
        </Drawer>
    );
}

export default BookingDrawer;
