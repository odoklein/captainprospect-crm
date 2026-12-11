// GET /api/sdr/my-stats: one SDR's own figures for a period and for the same
// stretch of the period before it (Monday to Tuesday against Monday to Tuesday,
// today until 15:00 against the same weekday last week until 15:00).
// What counts as an appel, a joint, a person, a RDV: lib/sdr-stats/rules.ts.

import type { SeriesPoint } from "@/lib/stats/types";

export type MyStatsPeriod = "today" | "week" | "month" | "quarter";

export interface MyTally {
    /** Real calls logged with a result (Action.channel = CALL, not written without a call). */
    calls: number;
    /** Calls where somebody was reached: a count of calls. */
    joined: number;
    /** RDV booked and kept, any channel. */
    meetings: number;
    /** Distinct people reached (the contact, else the company). */
    peopleJoined: number;
    /** Of `peopleJoined`: those with a kept RDV booked in the same period. */
    peopleToMeeting: number;
}

export interface HourRate {
    /** Hour of the day, Paris, 0 to 23. */
    hour: number;
    calls: number;
    joined: number;
}

export interface MyStats {
    period: MyStatsPeriod;
    /** Paris day, "yyyy-MM-dd". */
    today: string;
    current: MyTally;
    previous: MyTally;
    /** "hour" for today, "day" for the week and the month, "week" for 12 weeks. */
    granularity: "hour" | "day" | "week";
    /** One point an hour (today, 8 h to 19 h at least), a day (week, month) or a week (quarter), idle ones included. */
    series: SeriesPoint[];
    /** The period before, lined up with `series` by position; stops at the same moment. */
    previousSeries: SeriesPoint[];
    /** Raw result code → calls. */
    byResult: Record<string, number>;
    /** Calls and joints per hour of the day over the period; hours without a call are left out. */
    hours: HourRate[];
    /** Callbacks set in the period and already due: how many were followed up in time. */
    callbacks: { onTime: number; judged: number };
    /** RDV planned in the period that have a feedback: how many were no-shows. */
    noShows: { noShow: number; withFeedback: number };
}
