// Periods, file and link of the client's « Rapports » page. No React.

import { DateTime } from "luxon";
import type { Brand } from "@/lib/brand";
import type { ReportData } from "@/lib/reporting/types";

export const ZONE = "Europe/Paris";
export interface Range { from: string; to: string }
export type Preset = "this_month" | "last_month" | "last_3" | "since_launch";

export const PRESETS: { value: Preset; label: string }[] = [
    { value: "this_month", label: "Ce mois-ci" },
    { value: "last_month", label: "Mois dernier" },
    { value: "last_3", label: "3 derniers mois" },
    { value: "since_launch", label: "Depuis le début" },
];

const iso = (d: DateTime) => d.toISODate() as string;
export const todayInParis = () => DateTime.now().setZone(ZONE).startOf("day");

export function presetRange(preset: Preset, today: DateTime, launch: string | null): Range {
    const to = iso(today);
    switch (preset) {
        case "this_month": return { from: iso(today.startOf("month")), to };
        case "last_month": {
            const month = today.minus({ months: 1 });
            return { from: iso(month.startOf("month")), to: iso(month.endOf("month")) };
        }
        case "last_3": return { from: iso(today.minus({ months: 2 }).startOf("month")), to };
        case "since_launch": return { from: launch && launch <= to ? launch : iso(today.startOf("month")), to };
    }
}

/** A whole month, or up to today for the current one. `key` is YYYY-MM. */
export function monthRange(key: string, today: DateTime): Range {
    const start = DateTime.fromISO(`${key}-01`, { zone: ZONE });
    const end = start.endOf("month");
    return { from: iso(start), to: iso(end < today ? end : today) };
}

export function monthLabel(key: string): string {
    const label = DateTime.fromISO(`${key}-01`, { zone: "utc" }).setLocale("fr").toFormat("LLLL yyyy");
    return label.charAt(0).toUpperCase() + label.slice(1);
}

export function reportQuery(range: Range, missionId: string, compare: boolean): string {
    const q = new URLSearchParams({ dateFrom: range.from, dateTo: range.to, comparePrevious: String(compare) });
    if (missionId) q.set("missionId", missionId);
    return q.toString();
}

export const decimal = (value: number) => value.toLocaleString("fr-FR", { maximumFractionDigits: 1 });

/** Ready to paste in an email. */
export function summaryText(d: ReportData, compare: boolean, brand: Brand): string {
    const versus = (value: number | null | undefined, unit = " %") =>
        compare && value !== null && value !== undefined ? ` (${value > 0 ? "+" : ""}${decimal(value)}${unit} par rapport à la période précédente)` : "";
    const [contacts, qualified, meetings, conversion] = d.deltas ?? [];
    return [
        `Rapport ${brand.name}, ${d.missionLabel}`,
        `Période : ${d.periodLabel}`,
        "",
        `• Rendez-vous obtenus : ${d.meetingsBooked}${versus(meetings)}`,
        `• Contacts touchés : ${d.contactsReached}${versus(contacts)}`,
        `• Contacts intéressés : ${d.qualifiedLeads}${versus(qualified)}`,
        `• Taux de rendez-vous : ${decimal(d.conversionRate)} %${versus(conversion, " pt")}`,
        `• Opportunités : ${d.opportunities}`,
    ].join("\n");
}

export async function downloadReport(range: Range, missionId: string, compare: boolean) {
    const res = await fetch(`/api/client/reporting/pdf?${reportQuery(range, missionId, compare)}`);
    if (!res.ok) throw new Error("pdf");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `rapport-${range.from}_${range.to}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

export async function createShareLink(range: Range, missionId: string): Promise<string> {
    const res = await fetch("/api/client/reporting/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            missionId: missionId || null,
            dateFrom: DateTime.fromISO(range.from, { zone: ZONE }).startOf("day").toISO(),
            dateTo: DateTime.fromISO(range.to, { zone: ZONE }).endOf("day").toISO(),
        }),
    });
    const json = await res.json().catch(() => null);
    if (!json?.success || !json.data?.url) throw new Error(json?.error ?? "share");
    return json.data.url as string;
}
