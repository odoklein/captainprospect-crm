// What the client's companies page shows: stage colours, dates in words, and the
// CSV it can download. Pure, no React.

import { PORTAL_STAGE_LABELS, type PortalCompany, type PortalContact, type PortalStage, type PortalTreatment } from "@/lib/prospection-export/portal-types";

const timeZone = "Europe/Paris";
const dayMonthFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone });
const fullDateFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone });
const dateTimeFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
const timeFmt = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone });
const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

export const dayMonth = (iso: string) => dayMonthFmt.format(new Date(iso));
export const fullDate = (iso: string) => fullDateFmt.format(new Date(iso));
export const dateTime = (iso: string) => dateTimeFmt.format(new Date(iso));
export const time = (iso: string) => timeFmt.format(new Date(iso));

/** Always next to the stage in words: the colour alone never says it. */
export const STAGE_COLOR: Record<PortalStage, string> = {
    meeting: "#1f9d55",
    opportunity: "#0f8f86",
    callback: "#d4870a",
    in_progress: "#3b6fe0",
    closed: "var(--brand-neutral-400)",
    untreated: "var(--brand-neutral-300)",
};
export const EXCLUDED_COLOR = "#c2362b";

/** « il y a 3 jours », « dans 2 semaines ». */
export function ago(iso: string, nowMs: number): string {
    const diff = Date.parse(iso) - nowMs;
    const abs = Math.abs(diff);
    const minute = 60_000, hour = 60 * minute, day = 24 * hour;
    if (abs < hour) return rtf.format(Math.round(diff / minute), "minute");
    if (abs < day) return rtf.format(Math.round(diff / hour), "hour");
    if (abs < 30 * day) return rtf.format(Math.round(diff / day), "day");
    if (abs < 365 * day) return rtf.format(Math.round(diff / (30 * day)), "month");
    return rtf.format(Math.round(diff / (365 * day)), "year");
}

export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const contactName = (c: Pick<PortalContact, "firstName" | "lastName">) => [c.firstName, c.lastName].filter(Boolean).join(" ") || "Contact sans nom";
export const statusLabel = (c: PortalCompany) => (c.excludedAt ? "Ne pas contacter" : c.treatment.lastResultLabel);
export const statusColor = (c: PortalCompany) => (c.excludedAt ? EXCLUDED_COLOR : STAGE_COLOR[c.treatment.stage]);

/** What is planned next, or null. */
export function nextStep(t: PortalTreatment): string | null {
    if (t.meetingAt) return `RDV le ${dayMonth(t.meetingAt)}`;
    if (t.nextCallbackAt) return `Rappel le ${dayMonth(t.nextCallbackAt)}`;
    return null;
}

const HEADERS = [
    "Entreprise", "Secteur", "Taille", "Pays", "Téléphone entreprise", "Site web", "Mission", "Liste",
    "Contact", "Fonction", "Email", "Téléphone contact",
    "Étape", "Statut", "Tentatives", "Appels", "Dernier contact", "Prochain rappel", "RDV prévu", "Exclu",
];

/** One line per contact. French Excel: « ; » between cells. */
export function companiesCsv(companies: PortalCompany[]): string {
    const cell = (v: string | number | null | undefined) => {
        const s = String(v ?? "");
        // A text starting with = + - @ would run as a formula in Excel; a phone number may keep its +.
        const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().]+$/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
    };
    const at = (iso: string | null) => (iso ? `${fullDate(iso)} ${time(iso)}` : "");
    const line = (c: PortalCompany, ct: PortalContact | null, t: PortalTreatment) => [
        c.name, c.industry, c.size, c.country, c.phone, c.website, c.missionName, c.listName,
        ct ? [ct.firstName, ct.lastName].filter(Boolean).join(" ") : "", ct?.title, ct?.email, ct?.phone,
        PORTAL_STAGE_LABELS[t.stage], t.lastResultLabel, t.actionCount, t.callCount,
        at(t.lastActionAt), at(t.nextCallbackAt), at(t.meetingAt), c.excludedAt || ct?.excludedAt ? "Oui" : "",
    ].map(cell).join(";");
    const rows = companies.flatMap((c) => (c.contacts.length ? c.contacts.map((ct) => line(c, ct, ct.treatment)) : [line(c, null, c.treatment)]));
    return [HEADERS.map(cell).join(";"), ...rows].join("\r\n");
}

export function downloadCompanies(companies: PortalCompany[]) {
    const url = URL.createObjectURL(new Blob([`﻿${companiesCsv(companies)}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `mes-prospects-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}
