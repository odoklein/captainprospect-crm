import { useQuery } from "@tanstack/react-query";
import { SDR_MEETINGS_QUERY_KEY } from "@/lib/query-keys";
import { fetchJson } from "../_lib/api";
import type { Meeting } from "../_types";
import { parisMidnight } from "@/lib/api-v1/dates";

/** "YYYY-MM" (month the RDV was booked in) or "all". */
export type SdrMeetingsPeriod = string;

/** The current month in Paris, where primes and invoices are counted. */
export function currentMonthPeriod(now = new Date()): SdrMeetingsPeriod {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" }).format(now).slice(0, 7);
}

/** Month boundaries in Paris time (not the browser's), sent as exact instants. */
function monthRange(period: SdrMeetingsPeriod): { start: Date; end: Date } | null {
    const m = /^(\d{4})-(\d{2})$/.exec(period);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    return { start: parisMidnight(year, month, 1), end: parisMidnight(year, month + 1, 1) };
}

interface SdrMeetingsQueryOptions {
    /** Add every RDV still to come, whatever month it was booked in. */
    withUpcoming?: boolean;
}

/** `sdrId` (manager only, enforced server-side) reads another SDR's meetings. */
export function useSdrMeetingsQuery(period: SdrMeetingsPeriod, sdrId?: string, options: SdrMeetingsQueryOptions = {}) {
    const withUpcoming = !!options.withUpcoming;
    return useQuery({
        queryKey: [...SDR_MEETINGS_QUERY_KEY, period, sdrId ?? "me", withUpcoming ? "upcoming" : "month"],
        queryFn: async () => {
            const range = monthRange(period);
            const params = new URLSearchParams();
            if (sdrId) params.set("sdrId", sdrId);
            if (range) {
                // Bonuses are counted on the day the SDR booked the RDV, not the RDV date.
                params.set("dateField", "createdAt");
                params.set("startDate", range.start.toISOString());
                params.set("endDate", range.end.toISOString());
                if (withUpcoming) params.set("withUpcoming", "1");
            }
            const qs = params.toString();
            return fetchJson<Meeting[]>(`/api/sdr/meetings${qs ? `?${qs}` : ""}`);
        },
    });
}
