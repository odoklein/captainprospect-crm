// Pure rules of « Mes stats »: no DB, no clock. Same vocabulary as the manager's
// Statistiques page (lib/stats/metrics), with the SDR rules of ./rules: an RDV
// counts when it is kept (not cancelled by the SDR, not refused at the SAS), on
// any channel; calls are real CALL actions only.

import { DateTime } from "luxon";
import { CALLBACK_DUE_SOON_MS } from "../callbacks/due";
import { APP_TIMEZONE, isJoinedResult } from "../stats/metrics";
import type { SeriesPoint } from "../stats/types";
import { isKeptMeeting, personKey } from "./rules";
import type { HourRate, MyStats, MyStatsPeriod, MyTally } from "./types";

export interface CallRow {
    createdAt: Date;
    result: string;
    /** Kept for older callers: true when confirmationStatus is CANCELLED. */
    cancelled?: boolean;
    confirmationStatus?: string | null;
    /** Defaults to CALL. A RDV booked on another channel is a RDV, not a call. */
    channel?: string;
    contactId?: string | null;
    companyId?: string | null;
    /** Written without a phone call (lib/actions/no-call): never counted. The route filters them in SQL already. */
    noCall?: boolean;
}

/** A callback the SDR set: when it was set and the time it was set for. */
export interface CallbackRow {
    createdAt: Date;
    callbackDate: Date;
    contactId: string | null;
    companyId: string | null;
}

/** Any later action on the contacts or companies of those callbacks. */
export interface FollowUpRow {
    createdAt: Date;
    contactId: string | null;
    companyId: string | null;
}

export interface MyStatsExtras {
    callbacks?: CallbackRow[];
    followUps?: FollowUpRow[];
    /** MeetingFeedback.outcome of each RDV planned in the period that has a feedback. */
    meetingOutcomes?: string[];
}

export interface MyStatsRanges {
    granularity: "hour" | "day" | "week";
    start: DateTime;
    /** Last day drawn (the week goes to Friday even on Monday). */
    lastDay: DateTime;
    previousStart: DateTime;
    /** The same moment, one period earlier. */
    previousEnd: DateTime;
}

/** The hours always drawn for « Aujourd'hui », 8 h to 19 h included. */
export const TODAY_HOURS = { first: 8, last: 19 } as const;

export function myStatsRanges(period: MyStatsPeriod, nowDate: Date): MyStatsRanges {
    const now = DateTime.fromJSDate(nowDate).setZone(APP_TIMEZONE);
    if (period === "today") {
        // Against the same weekday last week, up to the same time: a Monday is read against a Monday.
        const start = now.startOf("day");
        return { granularity: "hour", start, lastDay: start, previousStart: start.minus({ weeks: 1 }), previousEnd: now.minus({ weeks: 1 }) };
    }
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

const isCall = (r: CallRow) => (r.channel ?? "CALL") === "CALL";
const isKept = (r: CallRow) => isKeptMeeting({ result: r.result, confirmationStatus: r.confirmationStatus ?? (r.cancelled ? "CANCELLED" : null) });

/** Adds one row to a point: calls and joints from calls only, RDV from any channel. */
function add(t: { calls: number; joined: number; meetings: number }, r: CallRow) {
    if (isCall(r)) {
        t.calls += 1;
        if (isJoinedResult(r.result)) t.joined += 1;
    }
    if (isKept(r)) t.meetings += 1;
}

export function tallyOf(rows: CallRow[]): MyTally {
    const t: MyTally = { calls: 0, joined: 0, meetings: 0, peopleJoined: 0, peopleToMeeting: 0 };
    const reached = new Set<string>();
    const booked = new Set<string>();
    for (const r of rows) {
        if (r.noCall) continue;
        add(t, r);
        const key = personKey(r.contactId, r.companyId);
        if (!key) continue;
        if (isCall(r) && isJoinedResult(r.result)) reached.add(key);
        if (isKept(r)) booked.add(key);
    }
    t.peopleJoined = reached.size;
    for (const key of booked) if (reached.has(key)) t.peopleToMeeting += 1;
    return t;
}

type Step = "hour" | "day" | "week";
const STEP: Record<Step, { hours: number } | { days: number } | { weeks: number }> = { hour: { hours: 1 }, day: { days: 1 }, week: { weeks: 1 } };
const KEY_FORMAT: Record<Step, string> = { hour: "yyyy-MM-dd'T'HH", day: "yyyy-MM-dd", week: "yyyy-MM-dd" };
const LABEL_FORMAT: Record<Step, string> = { hour: "H 'h'", day: "ccc d", week: "d LLL" };

function seriesOf(rows: CallRow[], first: DateTime, last: DateTime, step: Step): SeriesPoint[] {
    const points = new Map<string, SeriesPoint>();
    for (let d = first; d <= last; d = d.plus(STEP[step])) {
        const key = d.toFormat(KEY_FORMAT[step]);
        points.set(key, { key, label: d.setLocale("fr").toFormat(LABEL_FORMAT[step]), calls: 0, joined: 0, meetings: 0 });
    }
    for (const r of rows) {
        if (r.noCall) continue;
        const p = points.get(DateTime.fromJSDate(r.createdAt, { zone: APP_TIMEZONE }).startOf(step).toFormat(KEY_FORMAT[step]));
        if (p) add(p, r);
    }
    return [...points.values()];
}

/** Calls and joints per hour of the day (Paris), hours with calls only. */
export function hourRates(rows: CallRow[]): HourRate[] {
    const byHour = new Map<number, HourRate>();
    for (const r of rows) {
        if (r.noCall || !isCall(r)) continue;
        const hour = DateTime.fromJSDate(r.createdAt, { zone: APP_TIMEZONE }).hour;
        const h = byHour.get(hour) ?? { hour, calls: 0, joined: 0 };
        h.calls += 1;
        if (isJoinedResult(r.result)) h.joined += 1;
        byHour.set(hour, h);
    }
    return [...byHour.values()].sort((a, b) => a.hour - b.hour);
}

/**
 * « Rappels tenus à l'heure ». A callback is held in time when the next action on
 * the same contact (on the company when the callback named no contact) comes at
 * most 30 minutes after the time set; earlier also counts. A callback with no
 * action yet is judged once those 30 minutes are over (missed), not before.
 */
export function onTimeCallbacks(callbacks: CallbackRow[], followUps: FollowUpRow[], nowDate: Date): { onTime: number; judged: number } {
    const byKey = new Map<string, number[]>();
    const push = (key: string, t: number) => {
        const list = byKey.get(key);
        if (list) list.push(t);
        else byKey.set(key, [t]);
    };
    for (const f of followUps) {
        const t = f.createdAt.getTime();
        if (f.contactId) push(`contact:${f.contactId}`, t);
        if (f.companyId) push(`company:${f.companyId}`, t);
    }
    for (const list of byKey.values()) list.sort((a, b) => a - b);

    const now = nowDate.getTime();
    let onTime = 0;
    let judged = 0;
    for (const c of callbacks) {
        const due = c.callbackDate.getTime();
        if (due > now) continue;
        const key = personKey(c.contactId, c.companyId);
        if (!key) continue;
        const set = c.createdAt.getTime();
        const next = byKey.get(key)?.find((t) => t > set);
        const deadline = due + CALLBACK_DUE_SOON_MS;
        if (next !== undefined) {
            judged += 1;
            if (next <= deadline) onTime += 1;
        } else if (now > deadline) {
            judged += 1;
        }
    }
    return { onTime, judged };
}

/** « Absents au RDV »: no-shows among the RDV that have a feedback. */
export function noShowsOf(outcomes: string[]): { noShow: number; withFeedback: number } {
    return { noShow: outcomes.filter((o) => o === "NO_SHOW").length, withFeedback: outcomes.length };
}

/** `rows`: the SDR's calls, and RDV on any channel, since `previousStart`. */
export function computeMyStats(period: MyStatsPeriod, nowDate: Date, rows: CallRow[], extras: MyStatsExtras = {}): MyStats {
    const r = myStatsRanges(period, nowDate);
    const nowMs = nowDate.getTime();
    const currentRows = rows.filter((c) => c.createdAt.getTime() >= r.start.toMillis() && c.createdAt.getTime() <= nowMs);
    const previousRows = rows.filter((c) => c.createdAt.getTime() >= r.previousStart.toMillis() && c.createdAt.getTime() <= r.previousEnd.toMillis());

    const byResult: Record<string, number> = {};
    for (const c of currentRows) {
        // « Comment vos appels se terminent » is about calls only.
        if (c.noCall || !isCall(c)) continue;
        // A RDV refused at the SAS reads as cancelled, so « RDV obtenu » matches the RDV booked by phone.
        const code = c.result === "MEETING_BOOKED" && !isKept(c) ? "MEETING_CANCELLED" : c.result;
        byResult[code] = (byResult[code] ?? 0) + 1;
    }

    let series: SeriesPoint[];
    let previousSeries: SeriesPoint[];
    if (r.granularity === "hour") {
        // 8 h to 19 h, stretched to any earlier or later hour with activity.
        const hoursSeen = [...currentRows, ...previousRows].filter((c) => !c.noCall).map((c) => DateTime.fromJSDate(c.createdAt, { zone: APP_TIMEZONE }).hour);
        const first = Math.min(TODAY_HOURS.first, ...hoursSeen);
        const last = Math.max(TODAY_HOURS.last, ...hoursSeen);
        series = seriesOf(currentRows, r.start.set({ hour: first }), r.start.set({ hour: last }), "hour");
        // The dashed line stops at the hour it is now.
        previousSeries = seriesOf(previousRows, r.previousStart.set({ hour: first }), r.previousEnd.startOf("hour"), "hour");
    } else {
        series = seriesOf(currentRows, r.start, r.lastDay, r.granularity);
        previousSeries = seriesOf(previousRows, r.previousStart, r.previousEnd.startOf("day"), r.granularity);
    }

    const periodStart = r.start.toMillis();
    return {
        period,
        today: DateTime.fromJSDate(nowDate).setZone(APP_TIMEZONE).toFormat("yyyy-MM-dd"),
        current: tallyOf(currentRows),
        previous: tallyOf(previousRows),
        granularity: r.granularity,
        series,
        previousSeries,
        byResult,
        hours: hourRates(currentRows),
        callbacks: onTimeCallbacks(
            (extras.callbacks ?? []).filter((c) => c.createdAt.getTime() >= periodStart),
            extras.followUps ?? [],
            nowDate,
        ),
        noShows: noShowsOf(extras.meetingOutcomes ?? []),
    };
}
