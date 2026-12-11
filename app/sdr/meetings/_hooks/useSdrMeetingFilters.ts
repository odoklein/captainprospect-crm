import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { getRdvStatus, isAbsentToCallBack, isOpenNoShow, isPrimeEligible, isSetAsideNoShow } from "../_lib/formatters";
import { currentMonthPeriod, type SdrMeetingsPeriod } from "./useSdrMeetingsQuery";
import type { Meeting, StatusFilter } from "../_types";

// ============================================
// Mes RDV filters live in the URL, so Back, a reload and a shared link keep them:
//   ?status=absents   one of STATUS_SLUGS (absent = every absence on record)
//   ?mois=2026-11     month the RDV was booked in; « tout » = whole history;
//                     absent = the current month (plus every RDV still to come)
//   ?q=dupont         search
// ============================================

export const STATUS_SLUGS: Record<StatusFilter, string> = {
    all: "tous",
    upcoming: "a-venir",
    past: "passes",
    valid: "valides",
    absent: "absents",
    negative: "negatifs",
    cancelled: "annules",
    setAside: "mis-de-cote",
};

function parseStatus(raw: string | null): StatusFilter {
    if (!raw) return "all";
    const entry = (Object.entries(STATUS_SLUGS) as [StatusFilter, string][]).find(([key, slug]) => slug === raw || key === raw);
    return entry ? entry[0] : "all";
}

function parsePeriod(raw: string | null): SdrMeetingsPeriod {
    if (raw === "tout") return "all";
    if (raw && /^\d{4}-\d{2}$/.test(raw)) return raw;
    return currentMonthPeriod();
}

/** Replace some query parameters, keeping the others (read at call time, never stale). */
function useReplaceParams() {
    const router = useRouter();
    const pathname = usePathname();
    return useCallback(
        (patch: Record<string, string | null>) => {
            const next = new URLSearchParams(window.location.search);
            for (const [key, value] of Object.entries(patch)) {
                if (value === null || value === "") next.delete(key);
                else next.set(key, value);
            }
            const qs = next.toString();
            router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
        },
        [router, pathname],
    );
}

/** The month on screen (?mois=), read before the RDV are loaded. */
export function useSdrMeetingsPeriod() {
    const searchParams = useSearchParams();
    const replaceParams = useReplaceParams();
    const period = parsePeriod(searchParams.get("mois"));
    const setPeriod = useCallback(
        (next: SdrMeetingsPeriod) => replaceParams({ mois: next === "all" ? "tout" : next === currentMonthPeriod() ? null : next }),
        [replaceParams],
    );
    return { period, setPeriod };
}

export function useSdrMeetingFilters(meetings: Meeting[]) {
    const searchParams = useSearchParams();
    const replaceParams = useReplaceParams();

    const statusFilter = parseStatus(searchParams.get("status"));
    const urlQuery = searchParams.get("q") ?? "";

    const setStatusFilter = useCallback(
        (filter: StatusFilter) => replaceParams({ status: filter === "all" ? null : STATUS_SLUGS[filter] }),
        [replaceParams],
    );

    // The field answers at once; the URL follows after a short pause.
    const [query, setQueryState] = useState(urlQuery);
    const lastWritten = useRef(urlQuery);
    useEffect(() => {
        // Back / forward or a link changed the URL: the field follows.
        if (urlQuery !== lastWritten.current) {
            lastWritten.current = urlQuery;
            setQueryState(urlQuery);
        }
    }, [urlQuery]);
    useEffect(() => {
        if (query === lastWritten.current) return;
        const t = window.setTimeout(() => {
            lastWritten.current = query;
            replaceParams({ q: query.trim() ? query : null });
        }, 300);
        return () => window.clearTimeout(t);
    }, [query, replaceParams]);
    const setQuery = useCallback((value: string) => setQueryState(value), []);

    const stats = useMemo(() => {
        const upcoming = meetings.filter((m) => getRdvStatus(m) === "upcoming").length;
        const past = meetings.filter((m) => getRdvStatus(m) === "past").length;
        const cancelled = meetings.filter((m) => getRdvStatus(m) === "cancelled").length;
        // "Passés" is date-only; "Valides" is the prime-eligible subset of it.
        // Kept apart on purpose so an SDR can see both what happened and what pays.
        const valid = meetings.filter(isPrimeEligible).length;
        // Every absence on record; the ones to call back are in the banner.
        const absent = meetings.filter(isOpenNoShow).length;
        const absentToCall = meetings.filter(isAbsentToCallBack).length;
        // Negative verdicts are what the teams have to learn from, so they get
        // their own count instead of being lost in "Passés".
        const negative = meetings.filter((m) => m.meetingFeedback?.outcome === "NEGATIVE").length;
        const setAside = meetings.filter(isSetAsideNoShow).length;
        return { upcoming, past, cancelled, valid, absent, absentToCall, negative, setAside, all: meetings.length };
    }, [meetings]);

    const filteredMeetings = useMemo(() => {
        let statusScoped: Meeting[];
        if (statusFilter === "all") {
            statusScoped = meetings;
        } else if (statusFilter === "valid") {
            statusScoped = meetings.filter(isPrimeEligible);
        } else if (statusFilter === "absent") {
            statusScoped = meetings.filter(isOpenNoShow);
        } else if (statusFilter === "setAside") {
            statusScoped = meetings.filter(isSetAsideNoShow);
        } else if (statusFilter === "negative") {
            statusScoped = meetings.filter((m) => m.meetingFeedback?.outcome === "NEGATIVE");
        } else {
            statusScoped = meetings.filter((m) => getRdvStatus(m) === statusFilter);
        }

        const q = query.trim().toLowerCase();
        const queryScoped = q
            ? statusScoped.filter((m) => {
                const haystack = [
                    m.contact.firstName,
                    m.contact.lastName,
                    m.contact.company.name,
                    m.contact.company.industry,
                    m.mission?.name,
                    m.list?.name,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                return haystack.includes(q);
            })
            : statusScoped;

        // In « Absents », the ones still to call back come first.
        const absentRank = (m: Meeting) => (statusFilter === "absent" && isAbsentToCallBack(m) ? 0 : 1);
        return [...queryScoped].sort((a, b) => {
            if (absentRank(a) !== absentRank(b)) return absentRank(a) - absentRank(b);
            if (statusFilter === "absent" || statusFilter === "setAside") {
                const fa = a.meetingFeedback?.createdAt ? new Date(a.meetingFeedback.createdAt).getTime() : 0;
                const fb = b.meetingFeedback?.createdAt ? new Date(b.meetingFeedback.createdAt).getTime() : 0;
                return fb - fa;
            }
            const da = a.callbackDate ? new Date(a.callbackDate).getTime() : 0;
            const db = b.callbackDate ? new Date(b.callbackDate).getTime() : 0;
            return statusFilter === "upcoming" ? da - db : db - da;
        });
    }, [meetings, statusFilter, query]);

    return { statusFilter, setStatusFilter, query, setQuery, stats, filteredMeetings };
}
