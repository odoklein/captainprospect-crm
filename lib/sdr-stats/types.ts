// GET /api/sdr/my-stats: one SDR's own figures for a period and for the same
// stretch of the period before it (Monday to Tuesday against Monday to Tuesday).

import type { SeriesPoint } from "@/lib/stats/types";

export type MyStatsPeriod = "week" | "month" | "quarter";

export interface MyTally {
    /** Calls logged with a result (Action.channel = CALL). */
    calls: number;
    /** Calls where somebody was reached. */
    joined: number;
    /** RDV booked and not cancelled. */
    meetings: number;
}

export interface MyStats {
    period: MyStatsPeriod;
    /** Paris day, "yyyy-MM-dd". */
    today: string;
    current: MyTally;
    previous: MyTally;
    /** One point a day (week, month) or a week (quarter), idle ones included. */
    series: SeriesPoint[];
    /** The period before, lined up with `series` by position; stops at the same moment. */
    previousSeries: SeriesPoint[];
    /** Raw result code → calls. */
    byResult: Record<string, number>;
}
