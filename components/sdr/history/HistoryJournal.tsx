"use client";

// ============================================
// HISTORIQUE — what I did, as a journal grouped by day (aujourd'hui, hier,
// mardi 2 décembre…). Each line: time, channel, how it ended, who, the note
// and the call length. A line opens the prospect pane.
// ============================================

import { useMemo, useState } from "react";
import { Linkedin, Mail, Phone, Search, X } from "@/components/icons";
import { FIELD_BASE, FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

export interface JournalAction {
    id: string;
    companyId: string | null;
    result: string;
    resultLabel: string;
    channel: string;
    missionName?: string;
    contactName?: string;
    companyName?: string;
    phone?: string;
    note?: string;
    createdAt: string;
    duration: number | null;
}

type Tone = "success" | "warning" | "danger" | "info" | "neutral";
const TONE: Record<Tone, { dot: string; text: string }> = {
    success: { dot: "bg-success", text: "text-success-ink" },
    warning: { dot: "bg-warning", text: "text-warning-ink" },
    danger: { dot: "bg-danger", text: "text-danger-ink" },
    info: { dot: "bg-sky-500", text: "text-sky-800" },
    neutral: { dot: "bg-ink-4", text: "text-ink-2" },
};

function toneOf(code: string): Tone {
    if (code === "MEETING_BOOKED" || code === "INTERESTED" || code === "PROJET_A_SUIVRE") return "success";
    if (["CALLBACK_REQUESTED", "RAPPEL", "RELANCE"].includes(code)) return "warning";
    if (code.startsWith("REFUS") || ["NOT_INTERESTED", "DISQUALIFIED", "MEETING_CANCELLED", "HORS_CIBLE"].includes(code)) return "danger";
    if (code.includes("MAIL")) return "info";
    return "neutral";
}

function dayLabel(d: Date, now: Date): string {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return "Aujourd'hui";
    if (d.toDateString() === yesterday.toDateString()) return "Hier";
    const label = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

const duration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const CHANNEL_ICON = { CALL: Phone, EMAIL: Mail, LINKEDIN: Linkedin } as const;
const CHANNEL_NAME: Record<string, string> = { CALL: "Appel", EMAIL: "Email", LINKEDIN: "LinkedIn" };

export function HistoryJournal({ actions, onOpen }: { actions: JournalAction[]; onOpen: (a: JournalAction) => void }) {
    const [search, setSearch] = useState("");

    const days = useMemo(() => {
        const now = new Date();
        const q = search.trim().toLowerCase();
        const shown = q
            ? actions.filter((a) => `${a.contactName ?? ""} ${a.companyName ?? ""} ${a.note ?? ""} ${a.resultLabel} ${a.missionName ?? ""} ${a.phone ?? ""}`.toLowerCase().includes(q))
            : actions;
        const map = new Map<string, { label: string; items: JournalAction[] }>();
        for (const a of [...shown].sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime())) {
            const d = new Date(a.createdAt);
            const key = d.toDateString();
            if (!map.has(key)) map.set(key, { label: dayLabel(d, now), items: [] });
            map.get(key)!.items.push(a);
        }
        return [...map.entries()].map(([key, v]) => ({ key, ...v }));
    }, [actions, search]);

    return (
        <div className="space-y-6">
            <div className="relative max-w-md">
                <Search size={16} strokeWidth={1.75} absoluteStrokeWidth className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden />
                <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Nom, société, note, statut"
                    aria-label="Rechercher dans l'historique"
                    className={cn(FIELD_BASE, "h-10 pl-9 pr-9 text-[14px] [&::-webkit-search-cancel-button]:hidden")}
                />
                {search && (
                    <button type="button" onClick={() => setSearch("")} aria-label="Effacer la recherche" className={cn("absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-ink-4 hover:bg-surface-3 hover:text-ink", FOCUS_RING)}>
                        <X size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                    </button>
                )}
            </div>

            {days.length === 0 ? (
                <p className="rounded-card border border-dashed border-line px-6 py-10 text-center text-[14px] text-ink-3">Aucune action ne correspond à cette recherche.</p>
            ) : (
                days.map((day) => {
                    const calls = day.items.filter((a) => a.channel === "CALL").length;
                    return (
                        <section key={day.key} aria-labelledby={`jour-${day.key}`}>
                            <h2 id={`jour-${day.key}`} className="mb-3 flex items-baseline gap-3 text-[15px] font-semibold text-ink">
                                {day.label}
                                <span className="text-[13px] font-medium text-ink-3 tabular-nums">
                                    {day.items.length} action{day.items.length > 1 ? "s" : ""}
                                    {calls > 0 && calls !== day.items.length ? `, dont ${calls} appel${calls > 1 ? "s" : ""}` : ""}
                                </span>
                            </h2>
                            <ol className="overflow-hidden rounded-card border border-transparent bg-surface shadow-edge">
                                {day.items.map((a, i) => {
                                    const Icon = CHANNEL_ICON[a.channel as keyof typeof CHANNEL_ICON] ?? Phone;
                                    const tone = TONE[toneOf(a.result)];
                                    const name = a.contactName || a.companyName || "Prospect";
                                    const company = a.contactName ? a.companyName : null;
                                    const clickable = !!a.companyId;
                                    const time = new Date(a.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
                                    const row = (
                                        <>
                                            <span className="w-12 shrink-0 text-[13px] font-medium text-ink-3 tabular-nums">{time}</span>
                                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3" title={CHANNEL_NAME[a.channel] ?? a.channel}>
                                                <Icon size={14} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                                                <span className="sr-only">{CHANNEL_NAME[a.channel] ?? a.channel}</span>
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
                                                    <span className={cn("truncate text-[14px] font-semibold text-ink", clickable && "group-hover:underline group-hover:underline-offset-4")}>{name}</span>
                                                    {company && <span className="truncate text-[13px] text-ink-3">{company}</span>}
                                                </span>
                                                {a.note && <span className="mt-0.5 block truncate text-[13px] text-ink-2">{a.note}</span>}
                                            </span>
                                            <span className="hidden w-40 shrink-0 truncate text-right text-[12px] text-ink-3 lg:block">{a.missionName}</span>
                                            <span className="w-12 shrink-0 text-right text-[13px] text-ink-3 tabular-nums">{a.duration ? duration(a.duration) : ""}</span>
                                            <span className={cn("flex w-44 shrink-0 items-center justify-end gap-2 text-[13px] font-semibold", tone.text)}>
                                                <span className="truncate">{a.resultLabel}</span>
                                                <span className={cn("size-2 shrink-0 rounded-full", tone.dot)} aria-hidden />
                                            </span>
                                        </>
                                    );
                                    return (
                                        <li key={a.id} className={cn(i > 0 && "border-t border-line-subtle")}>
                                            {clickable ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpen(a)}
                                                    className="group flex min-h-14 w-full items-center gap-4 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
                                                >
                                                    {row}
                                                </button>
                                            ) : (
                                                <div className="flex min-h-14 items-center gap-4 px-4 py-2.5">{row}</div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ol>
                        </section>
                    );
                })
            )}
        </div>
    );
}
