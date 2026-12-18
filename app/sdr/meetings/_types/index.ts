import type { AbsenceState } from "../_lib/absence";

export type MeetingResult = "MEETING_BOOKED" | "MEETING_CANCELLED";

export interface MeetingFeedbackData {
    id: string;
    outcome: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "NO_SHOW";
    recontactRequested: "YES" | "NO" | "MAYBE";
    clientNote?: string | null;
    createdAt: string;
    /** Set when a manager put the absence on stand by — it leaves the SDR boards. */
    standByAt?: string | null;
    standByReason?: string | null;
    /** Set when a manager put the absence hors scope — retired for good, never to call back. */
    outOfScopeAt?: string | null;
    outOfScopeReason?: string | null;
}

/** A past absence of this RDV (moved in place or re-booked), oldest first. */
export interface RdvHistoryEntry {
    id: string;
    kind: "rescheduled" | "replaced";
    /** Feedback given on the old slot; null or NO_SHOW reads as an absence. */
    outcome?: string | null;
    rdvDate: string | null;
    bookingNote: string | null;
    clientNote: string | null;
    reportedAt: string | null;
    replacedAt: string | null;
    newDate: string | null;
}

export interface Meeting {
    id: string;
    createdAt: string;
    result?: MeetingResult;
    note?: string;
    callbackDate?: string | null;
    cancellationReason?: string;
    meetingType?: "VISIO" | "PHYSIQUE" | "TELEPHONIQUE" | null;
    meetingCategory?: "EXPLORATOIRE" | "BESOIN" | null;
    meetingAddress?: string | null;
    meetingJoinUrl?: string | null;
    meetingPhone?: string | null;
    confirmationStatus?: "PENDING" | "CONFIRMED" | "CANCELLED";
    meetingFeedback?: MeetingFeedbackData | null;
    /** Where this absence stands (server rule shared with /api/sdr/absent-rdvs); null when not an absence. */
    absenceState?: AbsenceState | null;
    history?: RdvHistoryEntry[];
    contact: {
        /** null on a RDV booked on a company with no contact (stand-in built from the company). */
        id: string | null;
        firstName: string | null;
        lastName: string | null;
        title: string | null;
        email: string | null;
        phone?: string | null;
        linkedin?: string | null;
        company: {
            id: string;
            name: string;
            country?: string | null;
            industry?: string | null;
            website?: string | null;
            size?: string | null;
            list?: {
                id: string;
                name: string;
            } | null;
        };
    };
    mission: {
        id: string;
        name: string;
        isActive?: boolean;
        client: {
            id: string;
            name: string;
        };
    } | null;
    list?: {
        id: string;
        name: string;
    } | null;
}

export interface Mission {
    id: string;
    name: string;
    client: {
        name: string;
    };
}

export interface List {
    id: string;
    name: string;
    mission: {
        id: string;
        name: string;
    };
}

export type RdvStatus = "upcoming" | "past" | "cancelled";
export type DetailDrawerTab = "detail" | "history";
export type StatusFilter = RdvStatus | "all" | "valid" | "absent" | "negative" | "setAside";
