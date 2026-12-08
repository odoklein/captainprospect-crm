// Pure rules of « Mes stats »: no DB, no clock. Same vocabulary as the manager's
// Statistiques page (lib/stats/metrics), except that a cancelled RDV is not counted,
// as in /api/sdr/stats: the SDR reads what they really keep.

import { DateTime } from "luxon";
import { APP_TIMEZONE, isJoinedResult } from "../stats/metrics";
import type { SeriesPoint } from "../stats/types";
import type { MyStats, MyStatsPeriod, MyTally } from "./types";

export interface CallRow {
    createdAt: Date;
    result: string;
    cancelled: boolean;
}

export interface MyStatsRanges {
    granularity: "day" | "week";
    start: DateTime;
    /** Last day drawn (the week goes to Friday even on Monday). */
    lastDay: DateTime;
    previousStart: DateTime;
    /** The same moment, one period earlier. */
    previousEnd: DateTime;
}

export function myStatsRanges(period: MyStatsPeriod, nowDate: Date): MyStatsRanges {
    const now = DateTime.fromJSDate(nowDate).setZone(APP_TIMEZONE);
    if (period === "month") {
        const start = now.startOf("month");
        // Luxon clamps 31 March minus one month to 28 February: the comparison never spills over.
        return { granularity: "day", start, lastDay: now.startOf("day"), previousStart: start.minus({ months: 1 }), previousEnd: now.minus({ months: 1 }) };
    }
    if (period === "quarter") {
        const start = now.startOf("week").minus({ weeks: 11 });
        return { granularity: "week", start, lastDay: now.startOf("day"), previousStart: start.minus({ weeks: 12 }), previousEnd: now.minus({ weeks: 12 }) };
    }
    const start = now.startOf("week");
    const friday = start.plus({ days: 4 });
    const today = now.startOf("day");
    return { granularity: "day", start, lastDay: today > friday ? today : friday, previousStart: start.minus({ weeks: 1 }), previousEnd: now.minus({ weeks: 1 }) };
}

const add = (t: MyTally, r: CallRow) => {
    t.calls += 1;
    if (isJoinedResult(r.result)) t.joined += 1;
    if (r.result === "MEETING_BOOKED" && !r.cancelled) t.meetings += 1;
};

function seriesOf(rows: CallRow[], start: DateTime, lastDay: DateTime, granularity: "day" | "week"): SeriesPoint[] {
    const points = new Map<string, SeriesPoint>();
    for (let d = start; d <= lastDay; d = d.plus(granularity === "week" ? { weeks: 1 } : { days: 1 })) {
        const key = d.toFormat("yyyy-MM-dd");
        points.set(key, { key, label: d.setLocale("fr").toFormat(granularity === "week" ? "d LLL" : "ccc d"), calls: 0, joined: 0, meetings: 0 });
    }
    for (const r of rows) {
        const p = points.get(DateTime.fromJSDate(r.createdAt, { zone: APP_TIMEZONE }).startOf(granularity).toFormat("yyyy-MM-dd"));
        if (p) add(p, r);
    }
    return [...points.values()];
}

/** `rows`: the SDR's calls since `previousStart`. */
export function computeMyStats(period: MyStatsPeriod, nowDate: Date, rows: CallRow[]): MyStats {
    const r = myStatsRanges(period, nowDate);
    const currentRows = rows.filter((c) => c.createdAt.getTime() >= r.start.toMillis());
    const previousRows = rows.filter((c) => c.createdAt.getTime() >= r.previousStart.toMillis() && c.createdAt.getTime() <= r.previousEnd.toMillis());
    const tally = (list: CallRow[]) => {
        const t: MyTally = { calls: 0, joined: 0, meetings: 0 };
        for (const c of list) add(t, c);
        return t;
    };
    const byResult: Record<string, number> = {};
    for (const c of currentRows) {
        // So the « RDV obtenu » line says the same number as the RDV figure.
        const code = c.result === "MEETING_BOOKED" && c.cancelled ? "MEETING_CANCELLED" : c.result;
        byResult[code] = (byResult[code] ?? 0) + 1;
    }
    return {
        period,
        today: DateTime.fromJSDate(nowDate).setZone(APP_TIMEZONE).toFormat("yyyy-MM-dd"),
        current: tally(currentRows),
        previous: tally(previousRows),
        series: seriesOf(currentRows, r.start, r.lastDay, r.granularity),
        previousSeries: seriesOf(previousRows, r.previousStart, r.previousEnd.startOf("day"), r.granularity),
        byResult,
    };
}
