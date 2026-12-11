// ============================================
// WHEN IS A CALLBACK DUE — one rule for every screen that counts or groups
// callbacks: the rail's Agenda badge, the « Rappels » card, the Rappels board,
// its statistics, the calling screen's row hints.
//
//   late      the time has passed
//   now       within the next 30 minutes
//   today     later today (Europe/Paris)
//   tomorrow  tomorrow (Europe/Paris)
//   later     after that
//   undated   no time set: shown apart, never counted as « à faire maintenant »
//
// « À faire » (the badge) = late + now.
// ============================================

import { DateTime } from "luxon";

export const CALLBACK_DUE_SOON_MS = 30 * 60 * 1000;
const ZONE = "Europe/Paris";

export type CallbackBucket = "late" | "now" | "today" | "tomorrow" | "later" | "undated";

export const CALLBACK_BUCKET_LABELS: Record<CallbackBucket, string> = {
    late: "En retard",
    now: "Maintenant",
    today: "Plus tard aujourd'hui",
    tomorrow: "Demain",
    later: "Plus tard",
    undated: "Sans date",
};

export function callbackBucket(callbackDate: Date | string | null | undefined, now: Date = new Date()): CallbackBucket {
    if (!callbackDate) return "undated";
    const d = typeof callbackDate === "string" ? new Date(callbackDate) : callbackDate;
    const t = d.getTime();
    if (Number.isNaN(t)) return "undated";
    const diff = t - now.getTime();
    if (diff < 0) return "late";
    if (diff <= CALLBACK_DUE_SOON_MS) return "now";
    const day = DateTime.fromJSDate(d, { zone: ZONE }).startOf("day");
    const today = DateTime.fromJSDate(now, { zone: ZONE }).startOf("day");
    if (+day === +today) return "today";
    if (+day === +today.plus({ days: 1 })) return "tomorrow";
    return "later";
}

/** « À faire » now: the badge, the card figure, the board's two first groups. */
export function isCallbackDue(callbackDate: Date | string | null | undefined, now: Date = new Date()): boolean {
    const b = callbackBucket(callbackDate, now);
    return b === "late" || b === "now";
}
