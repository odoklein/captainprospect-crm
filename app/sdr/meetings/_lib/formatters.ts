import type { Meeting, RdvStatus } from "../_types";

/**
 * Cancelled, whoever did it: the SDR sets result MEETING_CANCELLED, a manager
 * or the client only sets confirmationStatus CANCELLED.
 */
export function isCancelledRdv(m: Pick<Meeting, "result" | "confirmationStatus">): boolean {
    return m.result === "MEETING_CANCELLED" || m.confirmationStatus === "CANCELLED";
}

/**
 * An absence on record (the « Absents » filter): flagged NO_SHOW, not cancelled
 * or replaced, not set aside by a manager. Includes the ones not to call back
 * and the ones already called: see isAbsentToCallBack for the work list.
 *
 * Once the RDV has been replaced it is cancelled with the "replaced" reason,
 * and it drops off here instead of sitting there for good. A manager can also
 * park one ("absent en stand by") or retire it ("hors scope"): it stays
 * recorded, but it is not the SDR's to call back, so it leaves here too.
 */
export function isOpenNoShow(m: Meeting): boolean {
    return (
        m.meetingFeedback?.outcome === "NO_SHOW"
        && !m.meetingFeedback.standByAt
        && !m.meetingFeedback.outOfScopeAt
        && !isCancelledRdv(m)
    );
}

/**
 * An absence still to call back: the server's rule (absenceState "toCall",
 * same as GET /api/sdr/absent-rdvs): recontact asked, mission running, nothing
 * logged on the prospect since.
 */
export function isAbsentToCallBack(m: Meeting): boolean {
    return m.absenceState === "toCall";
}

/**
 * An absence a manager set aside (stand by or hors scope): still on record, but
 * not the SDR's to call back. It must not compete with the absences to work, so
 * it is counted and shown apart, in a quiet compact row.
 */
export function isSetAsideNoShow(m: Meeting): boolean {
    return (
        m.meetingFeedback?.outcome === "NO_SHOW"
        && !isCancelledRdv(m)
        && (!!m.meetingFeedback.standByAt || !!m.meetingFeedback.outOfScopeAt)
    );
}

/** Days since the RDV was missed (falls back to the report date). */
export function daysSinceMissed(m: Meeting, now = Date.now()): number | null {
    const ref = m.callbackDate ?? m.meetingFeedback?.createdAt;
    if (!ref) return null;
    return Math.max(0, Math.floor((now - new Date(ref).getTime()) / 86_400_000));
}

/**
 * A RDV that was missed and then replaced still opens in the action drawer: the
 * SDR needs the trail (what the client said, when it was missed, when it was
 * replaced) next to the history, not a bare booking form.
 */
export function hasAbsenceHistory(m: Meeting): boolean {
    return (m.history?.length ?? 0) > 0;
}

/**
 * Bookings made through a client calendar carry a machine-written note
 * ("RDV planifié via calendrier (X)", historically followed by an empty JSON
 * dump). It says nothing to whoever reads the card, so it is hidden here the
 * same way it already is in the client and commercial portals.
 */
const BOOKING_TRACE_NOTE = /^RDV planifié via calendrier[\s\S]*$/;

export function getDisplayNote(m: Meeting): string | null {
    const note = m.note?.trim();
    if (!note || BOOKING_TRACE_NOTE.test(note)) return null;
    return note;
}

/**
 * « Valides »: the RDV an SDR is actually paid a prime on: the date has passed
 * AND the client came back neutral or positive. A negative verdict, a no-show
 * or a RDV nobody has given feedback on yet is not prime-eligible, so it stays
 * out. Deliberately narrower than "Passés", which is date-only.
 */
export function isPrimeEligible(m: Meeting): boolean {
    if (getRdvStatus(m) !== "past") return false;
    const outcome = m.meetingFeedback?.outcome;
    return outcome === "POSITIVE" || outcome === "NEUTRAL";
}

export function getRdvStatus(m: Meeting): RdvStatus {
    if (isCancelledRdv(m)) return "cancelled";
    if (!m.callbackDate) return "upcoming";
    return new Date(m.callbackDate) > new Date() ? "upcoming" : "past";
}

export function getMeetingDisplayDate(m: Meeting): Date | null {
    return m.callbackDate ? new Date(m.callbackDate) : null;
}

/**
 * Format a Date for an <input type="datetime-local">, which expects a LOCAL
 * wall-clock string ("YYYY-MM-DDTHH:mm"). Using toISOString().slice(0,16) here
 * emits a UTC string that the input then re-reads as local time, silently
 * shifting the stored RDV by the browser's UTC offset on every open + save.
 */
export function toLocalDatetimeInput(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The next Monday to Friday (after today) at the given local hour. */
export function nextWorkingDayAt(hour: number, now: Date = new Date()): Date {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    d.setHours(hour, 0, 0, 0);
    return d;
}

/** Next Monday at the given local hour (a week ahead when today is Monday). */
export function nextMondayAt(hour: number, now: Date = new Date()): Date {
    const d = new Date(now);
    const day = d.getDay();
    d.setDate(d.getDate() + (day === 0 ? 1 : 8 - day));
    d.setHours(hour, 0, 0, 0);
    return d;
}

/** Quick picks offered when a RDV or a rappel moves: weekends are skipped. */
export function rescheduleShortcuts(now: Date = new Date()): { label: string; date: Date }[] {
    return [
        { label: "Dans 1 h", date: new Date(now.getTime() + 60 * 60 * 1000) },
        { label: "Dans 2 h", date: new Date(now.getTime() + 2 * 60 * 60 * 1000) },
        { label: "Prochain jour ouvré 9 h", date: nextWorkingDayAt(9, now) },
        { label: "Prochain jour ouvré 14 h", date: nextWorkingDayAt(14, now) },
        { label: "Lundi 9 h", date: nextMondayAt(9, now) },
    ];
}

export function getInitials(m: Meeting): string {
    const f = m.contact.firstName?.[0] ?? "";
    const l = m.contact.lastName?.[0] ?? "";
    return (f + l).toUpperCase() || "?";
}

export const AVATAR_COLORS = ["#6366f1", "#8b5cf6", "#059669", "#d97706", "#0ea5e9", "#ec4899", "#64748b"];

export function getAvatarColor(m: Meeting): string {
    let h = 0;
    for (let i = 0; i < m.id.length; i++) h = ((h << 5) - h) + m.id.charCodeAt(i);
    return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

export function formatScheduledDate(meeting: Pick<Meeting, "callbackDate">): string {
    if (!meeting.callbackDate) return "Date à confirmer";
    return new Date(meeting.callbackDate).toLocaleDateString("fr-FR", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export const formatCardTime = (d: Date) =>
    d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export const formatCardMonth = (d: Date) =>
    d.toLocaleDateString("fr-FR", { month: "short" }).toUpperCase().replace(".", "");
