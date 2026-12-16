// Which day the morning brief reads. Pure.
//
// The brief of a working day reads the previous working day, from its Paris
// midnight up to this morning's Paris midnight — so on Monday it reads Friday
// plus any weekend calls, and after a holiday the holiday's calls too.
// No brief on a weekend or a global holiday.

import { addDaysToKey } from "@/lib/planning/board-shared";
import { isWorkingDay, parisKey, parisMidnight, parisMinute } from "../calendar";

export const BRIEF_MINUTE = 8 * 60;

export interface BriefWindow {
    briefDate: string;
    readDay: string;
    from: Date;
    to: Date;
}

export function briefWindowFor(now: Date, holidays: ReadonlySet<string>): BriefWindow | null {
    const briefDate = parisKey(now);
    if (!isWorkingDay(briefDate, holidays)) return null;
    for (let i = 1; i <= 15; i++) {
        const readDay = addDaysToKey(briefDate, -i);
        if (isWorkingDay(readDay, holidays)) return { briefDate, readDay, from: parisMidnight(readDay), to: parisMidnight(briefDate) };
    }
    return null;
}

/** The cron acts from 08:00 Paris on working days (later ticks retry). */
export function isBriefTime(now: Date, holidays: ReadonlySet<string>): boolean {
    return parisMinute(now) >= BRIEF_MINUTE && isWorkingDay(parisKey(now), holidays);
}

const longFr = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "2026-12-15" → « Mardi 15 décembre » */
export function dayLabel(key: string): string {
    const s = longFr.format(new Date(`${key}T00:00:00Z`));
    return s.charAt(0).toUpperCase() + s.slice(1);
}
