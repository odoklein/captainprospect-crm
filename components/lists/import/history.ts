import { canonicalStatus } from "@/lib/statuses/catalog";
import { guessChannel, guessResult } from "@/lib/import/columns";
import { rowObject } from "@/lib/import/plan";
import { readActions, type ActionColumns } from "@/lib/import/rows";
import type { ImportTable } from "@/lib/import/table";

/** Past calls of the file: which columns hold them, and what their words mean. */
export interface HistorySettings {
    enabled: boolean;
    /** one: a single set of columns; several: one set per call (Appel 1, Appel 2…). */
    mode: "one" | "several";
    columns: ActionColumns;
    groups: ActionColumns[];
    /** Word of the file to CRM result, only where the manager chose; NOT_IMPORTED leaves it out. */
    results: Record<string, string>;
    channels: Record<string, string>;
    sdrId: string;
}

export const NOT_IMPORTED = "none";
export const NO_HISTORY: HistorySettings = { enabled: false, mode: "one", columns: {}, groups: [], results: {}, channels: {}, sdrId: "" };

const fold = (v: string) => v.trim().toLowerCase();

export interface HistorySummary {
    /** Distinct statuses of the file, most frequent first. */
    statuses: { value: string; count: number; result: string; /** Read by the small model, not chosen by the manager. */ suggested?: boolean }[];
    channels: { value: string; count: number; channel: "CALL" | "EMAIL" | "LINKEDIN" }[];
    /** Calls that will be written. */
    calls: number;
    undecided: number;
}

export function summarizeHistory(table: ImportTable, h: HistorySettings): HistorySummary {
    const statuses = new Map<string, { value: string; count: number }>();
    const channels = new Map<string, { value: string; count: number }>();
    const count = (map: typeof statuses, value: string) => {
        if (!value) return;
        const seen = map.get(fold(value));
        if (seen) seen.count++;
        else map.set(fold(value), { value, count: 1 });
    };
    for (const cells of table.rows) {
        for (const a of readActions(rowObject(table.headers, cells), h.columns, h.mode === "several" ? h.groups : [])) {
            count(statuses, a.status);
            count(channels, a.channel);
        }
    }
    const list = [...statuses.values()]
        .sort((a, b) => b.count - a.count)
        .map((s) => ({ ...s, result: canonicalStatus(h.results[fold(s.value)] ?? guessResult(s.value)) }));
    return {
        statuses: list,
        channels: [...channels.values()]
            .sort((a, b) => b.count - a.count)
            .map((c) => ({ ...c, channel: (h.channels[fold(c.value)] as "CALL" | undefined) ?? guessChannel(c.value) })),
        calls: list.filter((s) => s.result && s.result !== NOT_IMPORTED).reduce((n, s) => n + s.count, 0),
        undecided: list.filter((s) => !s.result).length,
    };
}

/** Fills the words nobody could read with what the small model understood (folded word to result). */
export function withSuggestions(summary: HistorySummary, suggested: Record<string, string>): HistorySummary {
    const statuses = summary.statuses.map((s) => {
        const result = s.result ? "" : canonicalStatus(suggested[fold(s.value)] ?? "");
        return result ? { ...s, result, suggested: true } : s;
    });
    return {
        ...summary,
        statuses,
        calls: statuses.filter((s) => s.result && s.result !== NOT_IMPORTED).reduce((n, s) => n + s.count, 0),
        undecided: statuses.filter((s) => !s.result).length,
    };
}

export const setResult = (h: HistorySettings, value: string, result: string): HistorySettings => ({ ...h, results: { ...h.results, [fold(value)]: result } });
export const setChannel = (h: HistorySettings, value: string, channel: string): HistorySettings => ({ ...h, channels: { ...h.channels, [fold(value)]: channel } });
