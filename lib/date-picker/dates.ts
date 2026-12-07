import {
    addDays,
    addMonths,
    endOfMonth,
    endOfYear,
    format,
    isValid,
    startOfDay,
    startOfMonth,
    startOfWeek,
    startOfYear,
    subMonths,
    subYears,
} from "date-fns";

// Pure date logic behind the BoardUI pickers (components/ui/BoardDatePicker,
// DateRangePicker, DateInput). Everything is local time, like the native
// date and datetime-local inputs these pickers replace.

export interface DayBounds {
    min?: Date | null;
    max?: Date | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");

/** "yyyy-MM-dd" (read as a local day), "yyyy-MM-ddTHH:mm" or a full ISO string. */
export function parseValue(value?: string | null): Date | null {
    if (!value) return null;
    const d = new Date(value.length === 10 ? `${value}T00:00` : value);
    return isValid(d) ? d : null;
}

/** A typed day: "8/12/2026", "08-12-26", "08122026", or "8/12" (current year). */
export function parseTypedDate(raw: string, now = new Date()): Date | null {
    const text = raw.trim();
    const m = /^(\d{1,2})[/.\-\s](\d{1,2})(?:[/.\-\s](\d{4}|\d{2}))?$/.exec(text) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text);
    if (!m) return null;
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = !m[3] ? now.getFullYear() : m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(year, month - 1, day);
    // new Date() rolls 31/02 over to March: refuse it instead.
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

/** A typed time: "14:30", "14h30", "14h", "9", "930" or "1430". */
export function parseTypedTime(raw: string): string | null {
    const text = raw.trim().toLowerCase().replace(/\s/g, "");
    const m = /^(\d{1,2})(?:[h:](\d{2})?)?$/.exec(text) ?? /^(\d{1,2})(\d{2})$/.exec(text);
    if (!m) return null;
    const h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    return h > 23 || min > 59 ? null : `${pad(h)}:${pad(min)}`;
}

export function atTime(day: Date, time: string): Date {
    const [h, m] = time.split(":").map(Number);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
}

export function isDayOut(day: Date, { min, max }: DayBounds): boolean {
    const d = startOfDay(day);
    return (!!min && d < startOfDay(min)) || (!!max && d > startOfDay(max));
}

export function isTimeOut(day: Date, time: string, { min, max }: DayBounds): boolean {
    const at = atTime(day, time);
    return (!!min && at < min) || (!!max && at > max);
}

export function clampDay(day: Date, { min, max }: DayBounds): Date {
    if (min && startOfDay(day) < startOfDay(min)) return startOfDay(min);
    if (max && startOfDay(day) > startOfDay(max)) return startOfDay(max);
    return startOfDay(day);
}

/** Slots of the working day. Any other time can be typed. */
export function timeSlots(step = 15, from = 7, to = 21): string[] {
    const out: string[] = [];
    for (let m = from * 60; m <= to * 60; m += step) out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
    return out;
}

/** Six Monday-first weeks; null for days of the neighbouring months. */
export function monthCells(month: Date): (Date | null)[] {
    const first = startOfMonth(month);
    const start = startOfWeek(first, { weekStartsOn: 1 });
    return Array.from({ length: 42 }, (_, i) => {
        const d = addDays(start, i);
        return d.getMonth() === first.getMonth() ? d : null;
    });
}

/** Where an arrow key moves the focus in the grid, or null for another key. */
export function keyTarget(key: string, day: Date): Date | null {
    const monday = startOfWeek(day, { weekStartsOn: 1 });
    switch (key) {
        case "ArrowLeft": return addDays(day, -1);
        case "ArrowRight": return addDays(day, 1);
        case "ArrowUp": return addDays(day, -7);
        case "ArrowDown": return addDays(day, 7);
        case "PageUp": return addMonths(day, -1);
        case "PageDown": return addMonths(day, 1);
        case "Home": return monday;
        case "End": return addDays(monday, 6);
        default: return null;
    }
}

/** Shortcuts of the single picker: ahead by default, backwards when the future is closed. */
export function dayPresets(now: Date, bounds: DayBounds): { label: string; day: Date }[] {
    const today = startOfDay(now);
    const pastOnly = !!bounds.max && startOfDay(bounds.max) <= today;
    const list = pastOnly
        ? [
              { label: "Aujourd'hui", day: today },
              { label: "Hier", day: addDays(today, -1) },
              { label: "Il y a 7 jours", day: addDays(today, -7) },
          ]
        : [
              { label: "Aujourd'hui", day: today },
              { label: "Demain", day: addDays(today, 1) },
              { label: "Lundi", day: addDays(startOfWeek(today, { weekStartsOn: 1 }), 7) },
              { label: "Dans 7 jours", day: addDays(today, 7) },
          ];
    const seen = new Set<string>();
    return list.filter(({ day }) => {
        const key = dayKey(day);
        if (seen.has(key) || isDayOut(day, bounds)) return false;
        seen.add(key);
        return true;
    });
}

export interface DayRange {
    start: Date | null;
    end: Date | null;
}

/** First click opens a range, the second closes it (in either direction). */
export function pickInRange(range: DayRange, day: Date): DayRange {
    if (!range.start || range.end) return { start: day, end: null };
    return day < range.start ? { start: day, end: range.start } : { start: range.start, end: day };
}

export function rangePresets(now: Date, bounds: DayBounds): { label: string; start: Date; end: Date }[] {
    const today = startOfDay(now);
    const lastMonth = subMonths(today, 1);
    const lastYear = subYears(today, 1);
    return [
        { label: "Aujourd'hui", start: today, end: today },
        { label: "Hier", start: addDays(today, -1), end: addDays(today, -1) },
        { label: "7 derniers jours", start: addDays(today, -6), end: today },
        { label: "Ce mois-ci", start: startOfMonth(today), end: startOfDay(endOfMonth(today)) },
        { label: "Mois dernier", start: startOfMonth(lastMonth), end: startOfDay(endOfMonth(lastMonth)) },
        { label: "Cette année", start: startOfYear(today), end: startOfDay(endOfYear(today)) },
        { label: "Année dernière", start: startOfYear(lastYear), end: startOfDay(endOfYear(lastYear)) },
    ]
        .filter((p) => !isDayOut(p.end, { min: bounds.min }) && !isDayOut(p.start, { max: bounds.max }))
        .map((p) => ({ ...p, start: clampDay(p.start, bounds), end: clampDay(p.end, bounds) }));
}
