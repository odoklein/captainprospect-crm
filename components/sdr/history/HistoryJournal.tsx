"use client";

// ============================================
// HISTORIQUE — what I did, as a journal grouped by day (aujourd'hui, hier,
// mardi 2 décembre…). Each line: time, channel, how it ended, who, the note
// and the call length. A line opens the prospect pane.
//
// Days are Paris days, like the counts the server sends: when a day is only
// partly loaded, its heading says so instead of showing the loaded count as
// the day's total.
// ============================================

import { useMemo } from "react";
import { Linkedin, Mail, Phone } from "@/components/icons";
import { FOCUS_RING } from "@/components/ui/recipes";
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

/** Per Paris day ("yyyy-mm-dd"), every matching action and the calls among them. */
export type JournalDayCounts = Record<string, { total: number; calls: number }>;

type Tone = "success" | "warning" | "danger" | "info" | "neutral";
const TONE: Record<Tone, { dot: string; text: string }> = {
    success: { dot: "bg-success", text: "text-success-ink" },
    warning: { dot: "bg-warning", text: "text-warning-ink" },
    danger: { dot: "bg-danger", text: "text-danger-ink" },
    info: { dot: "bg-info", text: "text-info-ink" },
    neutral: { dot: "bg-ink-4", text: "text-ink-2" },
};

function toneOf(code: string): Tone {
    if (code === "MEETING_BOOKED" || code === "INTERESTED" || code === "PROJET_A_SUIVRE") return "success";
    if (["CALLBACK_REQUESTED", "RAPPEL", "RELANCE"].includes(code)) return "warning";
    if (code.startsWith("REFUS") || ["NOT_INTERESTED", "DISQUALIFIED", "MEETING_CANCELLED", "HORS_CIBLE"].includes(code)) return "danger";
    if (code.includes("MAIL")) return "info";
    return "neutral";
}

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
const PARIS_TIME = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

/** "yyyy-mm-dd" of the Paris day an instant falls on. */
export function parisDayKey(d: Date): string {
    return PARIS_DAY.format(d);
}

function dayLabel(key: string, now: Date): string {
    const today = parisDayKey(now);
    const y = new Date(now.getTime() - 86_400_000);
    if (key === today) return "Aujourd'hui";
    if (key === parisDayKey(y)) return "Hier";
    // Noon UTC of that day: the weekday and date read the same in Paris.
    const d = new Date(`${key}T12:00:00Z`);
    const sameYear = key.slice(0, 4) === today.slice(0, 4);
    const label = d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
    return label.charAt(0).toUpperCase() + label.slice(1);
}

const duration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const CHANNEL_ICON = { CALL: Phone, EMAIL: Mail, LINKEDIN: Linkedin } as const;
const CHANNEL_NAME: Record<string, string> = { CALL: "Appel", EMAIL: "Email", LINKEDIN: "LinkedIn" };

function countLine(total: number, calls: number): string {
    const actions = `${total} ${total > 1 ? "actions" : "action"}`;
    if (calls > 0 && calls !== total) return `${actions}, dont ${calls} ${calls > 1 ? "appels" : "appel"}`;
    return actions;
}

export function HistoryJournal({
    actions,
    dayCounts,
    onOpen,
}: {
    actions: JournalAction[];
    /** Server counts per day; without them a day shows what is loaded. */
    dayCounts?: JournalDayCounts | null;
    onOpen: (a: JournalAction) => void;
}) {
    const days = useMemo(() => {
        const now = new Date();
        const map = new Map<string, JournalAction[]>();
        for (const a of [...actions].sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime())) {
            const key = parisDayKey(new Date(a.createdAt));
            const list = map.get(key);
            if (list) list.push(a);
            else map.set(key, [a]);
        }
        return [...map.entries()].map(([key, items]) => ({ key, label: dayLabel(key, now), items }));
    }, [actions]);

    return (
        <div className="space-y-6">
            {days.map((day) => {
                const loadedCalls = day.items.filter((a) => a.channel === "CALL").length;
                const server = dayCounts?.[day.key];
                const total = server?.total ?? day.items.length;
                const calls = server?.calls ?? loadedCalls;
                const partial = total > day.items.length;
                const headingId = `jour-${day.key}`;
                return (
                    <section key={day.key} aria-labelledby={headingId}>
                        <h2 id={headingId} className="mb-3 flex flex-wrap items-baseline gap-x-3 text-[16px] font-semibold text-ink">
                            {day.label}
                            <span className="text-[13px] font-medium text-ink-3 tabular-nums">
                                {countLine(total, calls)}
                                {partial && `, ${day.items.length} ${day.items.length > 1 ? "affichées" : "affichée"} pour l'instant`}
                            </span>
                        </h2>
                        <ol className="overflow-hidden rounded-card border border-transparent bg-surface shadow-edge">
                            {day.items.map((a, i) => {
                                const Icon = CHANNEL_ICON[a.channel as keyof typeof CHANNEL_ICON] ?? Phone;
                                const tone = TONE[toneOf(a.result)];
                                const name = a.contactName || a.companyName || "Prospect";
                                const company = a.contactName ? a.companyName : null;
                                const clickable = !!a.companyId;
                                const time = PARIS_TIME.format(new Date(a.createdAt));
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
                                            {a.note && <span className="mt-0.5 block truncate text-[13px] text-ink-2" title={a.note}>{a.note}</span>}
                                            {!clickable && (
                                                <span className="mt-0.5 block text-[12px] text-ink-3">Aucune société liée : la fiche ne peut pas s&apos;ouvrir.</span>
                                            )}
                                        </span>
                                        <span className="hidden w-40 shrink-0 truncate text-right text-[12px] text-ink-3 lg:block" title={a.missionName}>{a.missionName}</span>
                                        <span className="w-12 shrink-0 text-right text-[13px] text-ink-3 tabular-nums">
                                            {a.duration ? (
                                                <>
                                                    <span className="sr-only">Durée </span>
                                                    {duration(a.duration)}
                                                </>
                                            ) : ""}
                                        </span>
                                        <span className={cn("flex w-44 shrink-0 items-center justify-end gap-2 text-[13px] font-semibold", tone.text)}>
                                            <span className="truncate" title={a.resultLabel}>{a.resultLabel}</span>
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
                                                className={cn(
                                                    "group flex min-h-14 w-full items-center gap-4 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2/70",
                                                    FOCUS_RING,
                                                    "focus-visible:ring-inset focus-visible:ring-offset-0",
                                                )}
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
            })}
        </div>
    );
}
