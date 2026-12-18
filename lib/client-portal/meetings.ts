// The client's « Rendez-vous » page: what a meeting is, where it stands, and the
// two files it can give (calendar event, CSV). Pure, no React.

import { brandIcsProdId, type Brand } from "@/lib/brand";
import { hasMeetingStarted, isNoShowReportWindowOpen, NO_SHOW_REPORT_WINDOW_HOURS } from "@/lib/meetings/noShowWindow";

interface MeetingCompany {
    id: string;
    name: string;
    phone?: string | null;
    industry?: string | null;
    country?: string | null;
    website?: string | null;
    size?: string | null;
}

export interface MeetingFeedback {
    id: string;
    outcome: string;
    recontactRequested: string;
    clientNote?: string | null;
}

/** One row of GET /api/clients/[id]/meetings (`allMeetings`). */
export interface ClientMeeting {
    id: string;
    createdAt: string;
    callbackDate?: string | null;
    result?: string;
    note?: string | null;
    rdvFiche?: {
        contexte?: string;
        besoinsProblemes?: string;
        solutionsEnPlace?: string;
        objectionsFreins?: string;
        notesImportantes?: string;
        [k: string]: unknown;
    } | null;
    rdvFicheUpdatedAt?: string | null;
    cancellationReason?: string | null;
    contact: {
        id: string;
        firstName: string | null;
        lastName: string | null;
        title: string | null;
        email: string | null;
        phone?: string | null;
        linkedin?: string | null;
        customData?: Record<string, unknown> | null;
        company: MeetingCompany;
    } | null;
    company?: MeetingCompany | null;
    campaign: { id: string; name: string; mission: { id: string; name: string } };
    interlocuteur?: { id: string; firstName?: string | null; lastName?: string | null; title?: string | null } | null;
    /** Feedback given on earlier dates of this RDV (absences and avis), archived when it was moved. */
    absenceHistory?: {
        id: string;
        outcome?: string | null;
        clientNote?: string | null;
        reportedAt?: string | null;
        previousCallbackDate?: string | null;
        newCallbackDate?: string | null;
        replacedAt?: string | null;
    }[];
    meetingFeedback?: MeetingFeedback | null;
    meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null;
    meetingAddress?: string | null;
    meetingJoinUrl?: string | null;
    meetingPhone?: string | null;
}

export type MeetingStatus = "upcoming" | "past" | "absent" | "cancelled";

export function meetingStatus(m: ClientMeeting): MeetingStatus {
    if (m.result === "MEETING_CANCELLED") return "cancelled";
    // Reported absent (by the client or a manager): its own filter instead of being lost in « Passés ».
    if (m.meetingFeedback?.outcome === "NO_SHOW") return "absent";
    if (!m.callbackDate) return "upcoming";
    return new Date(m.callbackDate) >= new Date() ? "upcoming" : "past";
}

/** A past meeting the client has not told us about yet. */
export const isFeedbackOwed = (m: ClientMeeting) => meetingStatus(m) === "past" && !m.meetingFeedback;

/**
 * Why « Contact absent » cannot be reported, or null when it can. Same rules as
 * the API: a prospect can only miss a meeting that has started, and the client
 * has a limited time to say so.
 */
export function absenceBlockedReason(m: ClientMeeting): string | null {
    if (meetingStatus(m) === "cancelled") return "Ce rendez-vous est annulé.";
    if (!hasMeetingStarted(m.callbackDate)) return "Possible à partir de l'heure du rendez-vous.";
    if (!isNoShowReportWindowOpen(m.callbackDate)) return `Possible pendant ${NO_SHOW_REPORT_WINDOW_HOURS} h après le rendez-vous. Ce délai est dépassé : contactez votre équipe.`;
    return null;
}

export const OUTCOME_LABEL: Record<string, string> = { POSITIVE: "Positif", NEUTRAL: "Neutre", NEGATIVE: "Négatif", NO_SHOW: "Contact absent" };
export const STATUS_LABEL: Record<MeetingStatus, string> = { upcoming: "À venir", past: "Passé", absent: "Absent", cancelled: "Annulé" };
export const FORMAT_LABEL = { VISIO: "Visio", PHYSIQUE: "Sur place", TELEPHONIQUE: "Téléphone" } as const;

/** What the client asked for on an absence, and what happens next. */
export const RECONTACT: Record<string, { label: string; next: string }> = {
    YES: { label: "À recontacter", next: "L'équipe rappelle le prospect pour fixer une nouvelle date. Le rendez-vous repassera alors dans « À venir »." },
    MAYBE: { label: "Peut-être à recontacter", next: "L'équipe reviendra vers vous avant de rappeler le prospect." },
    NO: { label: "Ne pas recontacter", next: "Le rendez-vous est clôturé comme absent. Le prospect ne sera pas rappelé." },
};

// ── Names ─────────────────────────────────────────────────────────────────

const fullName = (p: { firstName?: string | null; lastName?: string | null } | null | undefined) => [p?.firstName, p?.lastName].filter(Boolean).join(" ");
export const meetingCompany = (m: ClientMeeting) => m.contact?.company ?? m.company ?? null;
export const companyLabel = (m: ClientMeeting) => meetingCompany(m)?.name ?? "Entreprise inconnue";
export const personLabel = (m: ClientMeeting) => fullName(m.contact) || (m.contact ? "Contact" : companyLabel(m));
export const commercialLabel = (m: ClientMeeting) => (m.interlocuteur ? fullName(m.interlocuteur) || "Commercial assigné" : null);
export const meetingPhones = (m: ClientMeeting) => [...new Set([m.contact?.phone, m.contact?.company?.phone, m.company?.phone].map((p) => p?.trim()).filter((p): p is string => !!p))];

export function matchesSearch(m: ClientMeeting, query: string): boolean {
    const q = query.trim().toLowerCase();
    return !q || [personLabel(m), companyLabel(m), commercialLabel(m), m.campaign.mission.name].filter(Boolean).join(" ").toLowerCase().includes(q);
}

/** How to attend: the button that opens the call, the map or the phone. */
export function attendLink(m: ClientMeeting): { href: string; label: string } | null {
    if (m.meetingType === "VISIO" && m.meetingJoinUrl && /^https?:/i.test(m.meetingJoinUrl)) return { href: m.meetingJoinUrl, label: "Rejoindre la visio" };
    if (m.meetingType === "PHYSIQUE" && m.meetingAddress) return { href: `https://maps.google.com/?q=${encodeURIComponent(m.meetingAddress)}`, label: "Voir l'itinéraire" };
    if (m.meetingType === "TELEPHONIQUE") {
        const phone = m.meetingPhone || meetingPhones(m)[0];
        if (phone) return { href: `tel:${phone.replace(/\s+/g, "")}`, label: `Appeler le ${phone}` };
    }
    return null;
}

// ── Dates, always in Paris time ───────────────────────────────────────────

const TZ = "Europe/Paris";
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const meetingTime = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
export const longDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
const dayKey = (d: Date) => d.toLocaleDateString("fr-CA", { timeZone: TZ });

export function meetingDay(iso: string, now = new Date()): string {
    const at = new Date(iso);
    const key = dayKey(at);
    if (key === dayKey(now)) return "Aujourd'hui";
    if (key === dayKey(new Date(now.getTime() + 86_400_000))) return "Demain";
    const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
    return capital(at.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: TZ }));
}

/** The heading a meeting sits under: near dates by name when looking ahead, else its month. */
export function meetingGroup(m: ClientMeeting, ahead: boolean, now = new Date()): string {
    if (!m.callbackDate) return "Date à confirmer";
    const key = dayKey(new Date(m.callbackDate));
    if (ahead) {
        const today = Date.parse(dayKey(now));
        const days = Math.round((Date.parse(key) - today) / 86_400_000);
        // Monday = 0: what is left of this week, then the next one.
        const left = 6 - ((new Date(today).getUTCDay() + 6) % 7);
        if (days === 0) return "Aujourd'hui";
        if (days <= left) return "Cette semaine";
        if (days <= left + 7) return "Semaine prochaine";
    }
    const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
    return capital(new Date(m.callbackDate).toLocaleDateString("fr-FR", { month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: TZ }));
}

/** « Dans 25 min », « Aujourd'hui à 14:00 », « Mar. 15 déc. à 10:00 ». */
export function meetingWhen(iso: string, now = new Date()): string {
    const minutes = Math.ceil((Date.parse(iso) - now.getTime()) / 60_000);
    if (minutes >= 0 && minutes < 1) return "Maintenant";
    if (minutes > 0 && minutes < 60) return `Dans ${minutes} min`;
    return `${meetingDay(iso, now)} à ${meetingTime(iso)}`;
}

/** Three dates to move a meeting to, at the same hour: the next working day, then one and two weeks on. */
export function rescheduleIdeas(m: ClientMeeting, now = new Date()): Date[] {
    const from = m.callbackDate ? new Date(m.callbackDate) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10);
    const after = (days: number) => { const d = new Date(from); d.setDate(d.getDate() + days); return d; };
    // Counted from the meeting, or from today when it is behind us.
    const behind = Math.max(0, Math.ceil((now.getTime() - from.getTime()) / 86_400_000));
    let next = behind + 1;
    while ([0, 6].includes(after(next).getDay())) next++;
    const weeks = Math.ceil((behind + 1) / 7);
    const dates = [after(next), after(weeks * 7), after((weeks + 1) * 7)].filter((d) => ![0, 6].includes(d.getDay()));
    return dates.filter((d, i) => dates.findIndex((x) => x.getTime() === d.getTime()) === i).sort((a, b) => a.getTime() - b.getTime());
}

/** A date as the date picker holds it: local, YYYY-MM-DDTHH:mm. */
export function pickerValue(d: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ── Files ─────────────────────────────────────────────────────────────────

function download(content: string, type: string, name: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");

export function meetingIcs(m: ClientMeeting, brand: Brand, now = new Date()): string {
    const start = new Date(m.callbackDate as string);
    const place = m.meetingType === "VISIO" ? m.meetingJoinUrl : m.meetingType === "PHYSIQUE" ? m.meetingAddress : m.meetingPhone;
    return [
        "BEGIN:VCALENDAR", "VERSION:2.0", brandIcsProdId("RDV", brand), "BEGIN:VEVENT",
        `UID:${m.id}@rdv`, `DTSTAMP:${icsDate(now)}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(new Date(start.getTime() + 30 * 60_000))}`,
        `SUMMARY:${icsText(`RDV ${personLabel(m)} (${companyLabel(m)})`)}`,
        ...(place ? [`LOCATION:${icsText(place)}`] : []),
        "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
}

export function downloadIcs(m: ClientMeeting, brand: Brand) {
    download(meetingIcs(m, brand), "text/calendar;charset=utf-8", `rdv-${personLabel(m).replace(/\s+/g, "-").toLowerCase()}.ics`);
}

const CSV_HEADERS = ["Date", "Heure", "Statut", "Mission", "Commercial", "Prénom", "Nom", "Poste", "Email", "Téléphone", "LinkedIn", "Entreprise", "Secteur", "Pays", "Taille", "Site web", "Note", "Retour", "Recontact", "Commentaire"];

export function meetingsCsv(meetings: ClientMeeting[]): string {
    const cell = (v: unknown) => {
        const s = String(v ?? "");
        // A text starting with = + - @ would run as a formula in Excel; a phone number may keep its +.
        const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().]+$/.test(s) ? `'${s}` : s;
        return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const rows = meetings.map((m) => {
        const co = meetingCompany(m);
        const fb = m.meetingFeedback;
        return [
            m.callbackDate ? new Date(m.callbackDate).toLocaleDateString("fr-FR", { timeZone: TZ }) : "", m.callbackDate ? meetingTime(m.callbackDate) : "",
            STATUS_LABEL[meetingStatus(m)], m.campaign.mission.name, commercialLabel(m),
            m.contact?.firstName, m.contact?.lastName, m.contact?.title, m.contact?.email, m.contact?.phone, m.contact?.linkedin,
            co?.name, co?.industry, co?.country, co?.size, co?.website, m.note,
            fb ? OUTCOME_LABEL[fb.outcome] ?? fb.outcome : "", fb?.outcome === "NO_SHOW" ? RECONTACT[fb.recontactRequested]?.label : "", fb?.clientNote,
        ].map(cell).join(",");
    });
    return [CSV_HEADERS.join(","), ...rows].join("\n");
}

export function downloadCsv(meetings: ClientMeeting[]) {
    download(`﻿${meetingsCsv(meetings)}`, "text/csv;charset=utf-8", `mes-rendez-vous-${new Date().toISOString().slice(0, 10)}.csv`);
}
