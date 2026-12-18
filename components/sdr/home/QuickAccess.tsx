"use client";

// ============================================
// QUICK ACCESS — the first thing an SDR sees after login, on the calling screen
// while no prospect is open (components/sdr/cockpit/Cockpit.tsx, EmptyStage).
//
//   QuickAccess     — three live cards (Rappels, Mes RDV, Mes stats), then a slim row
//                     for what is only a door (messages, tâches, calendrier, historique).
//   QuickAccessBar  — the same doors as one line of pills, above the table view.
//
// Tiles, chips and the counting figures are the BoardUI ones (components/ui/board.tsx).
//
// A card answers before it is opened: how many, who, when. R, V and S open the three
// (single keys: off in Paramètres > Raccourcis clavier, and their hints go with them).
// A figure that fails to load leaves a plain working link, never an error.
// ============================================

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { ArrowUpRight, BarChart3, CalendarCheck, CalendarClock, CalendarDays, History, ListTodo, MessageSquareText, type LucideIcon } from "@/components/icons";
import { Kbd } from "@/components/ui";
import { Chip, DeltaChip, IconTile, percentChange, useCountUp } from "@/components/ui/board";
import { FOCUS_RING } from "@/components/ui/recipes";
import { urgentTaskCount, useMyTasksFeed } from "@/components/sdr/MyTasksButton";
import type { MyStats } from "@/lib/sdr-stats/types";
import { singleKeyShortcutsOn, useSingleKeyShortcuts } from "@/lib/sdr/shortcuts";
import { cn } from "@/lib/utils";
import { isHrefOpen } from "@/lib/navigation/features";
import { useLicenseFeatures } from "@/lib/runtime-config/license";
import { useCallbacksDue, useMyStats, useQuickAccess } from "./data";

const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";
const plural = (n: number, one: string, many = `${one}s`) => (n > 1 ? many : one);
const timeOf = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** « Aujourd'hui à 14:30 », « Demain à 10:00 », « Jeu. 12 déc. à 10:00 ». */
function whenLabel(iso: string, now = new Date()): string {
    const d = new Date(iso);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (d.toDateString() === now.toDateString()) return `Aujourd'hui à ${timeOf(d)}`;
    if (d.toDateString() === tomorrow.toDateString()) return `Demain à ${timeOf(d)}`;
    const day = d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
    return `${day.charAt(0).toUpperCase()}${day.slice(1)} à ${timeOf(d)}`;
}

// ── Card ─────────────────────────────────────────────────────────────────────

function QuickCard({
    href,
    icon,
    label,
    shortcut,
    tile,
    loading,
    children,
}: {
    href: string;
    icon: LucideIcon;
    label: string;
    shortcut: string;
    /** One hue a destination, the same every day. */
    tile: ComponentProps<typeof IconTile>["tone"];
    loading: boolean;
    children: ReactNode;
}) {
    const keysOn = useSingleKeyShortcuts();
    return (
        <Link
            href={href}
            aria-keyshortcuts={keysOn ? shortcut : undefined}
            aria-busy={loading || undefined}
            className={cn(
                // 12 px inset around 12 px tiles: 24 px card radius.
                "group @container flex h-[132px] min-w-0 flex-col justify-between rounded-card border border-transparent bg-surface p-3 shadow-edge",
                "transition-[box-shadow,translate,scale] duration-200 hover:-translate-y-0.5 hover:shadow-edge-hover active:translate-y-0 active:scale-[0.98] active:duration-100",
                "[-webkit-tap-highlight-color:transparent] motion-reduce:translate-y-0 motion-reduce:transition-none",
                EASE,
                FOCUS_RING,
            )}
        >
            <span className="flex items-center gap-2">
                <IconTile icon={icon} tone={tile} className="rounded-control" />
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{label}</span>
                {/* The key at rest, the way out on hover: same 20 px box, so nothing moves.
                    Single keys off: only the arrow, on hover. */}
                <span className="relative grid h-5 min-w-5 shrink-0 place-items-center" aria-hidden>
                    {keysOn && <Kbd className={cn("transition-[opacity,scale] duration-150 group-hover:scale-75 group-hover:opacity-0 motion-reduce:transition-none", EASE)}>{shortcut}</Kbd>}
                    <ArrowUpRight
                        size={18}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className={cn(
                            "absolute -translate-x-1 translate-y-1 text-ink opacity-0 transition-[opacity,translate] duration-150 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100 motion-reduce:transition-none",
                            EASE,
                        )}
                    />
                </span>
            </span>
            <span className="block min-w-0 px-0.5 pb-0.5">
                {loading ? (
                    <span className="block space-y-2" aria-hidden>
                        <span className="block h-6 w-14 animate-pulse rounded-md bg-surface-3 motion-reduce:animate-none" />
                        <span className="block h-3 w-4/5 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
                    </span>
                ) : (
                    children
                )}
            </span>
        </Link>
    );
}

const Figure = ({ children }: { children: ReactNode }) => (
    <span className="text-[24px] font-semibold leading-7 tracking-[-0.02em] text-ink tabular-nums">{children}</span>
);
const Headline = ({ children }: { children: ReactNode }) => (
    <span className="block truncate text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink">{children}</span>
);
const Caption = ({ children }: { children: ReactNode }) => <span className="mt-1 block truncate text-[12px] leading-4 text-ink-3 tabular-nums">{children}</span>;

// ── The three cards ──────────────────────────────────────────────────────────

function CallbacksCard() {
    const { data, isPending } = useCallbacksDue();
    const due = data?.dueCount ?? 0;
    const shownDue = Math.round(useCountUp(due));
    const next = data?.nextCallbackDate ?? null;
    return (
        <QuickCard href="/sdr/callbacks" icon={CalendarClock} label="Rappels" shortcut="R" tile="amber" loading={isPending}>
            {!data ? (
                <Caption>Ouvrir mes rappels</Caption>
            ) : due > 0 ? (
                <>
                    <span className="flex items-center gap-2">
                        <Figure>{shownDue}</Figure>
                        <Chip tone="amber">à faire</Chip>
                    </span>
                    <Caption>{next ? `Puis ${whenLabel(next).toLowerCase()}` : "Aucun autre rappel prévu"}</Caption>
                </>
            ) : next ? (
                <>
                    <Headline>{data.nextName ?? "Prochain rappel"}</Headline>
                    <Caption>{whenLabel(next)}</Caption>
                </>
            ) : (
                <>
                    <Headline>À jour</Headline>
                    <Caption>Aucun rappel prévu</Caption>
                </>
            )}
        </QuickCard>
    );
}

function MeetingsCard() {
    const { data, isPending } = useQuickAccess();
    const rdv = data?.rdv;
    const next = rdv?.next ?? null;
    const date = next ? new Date(next.at) : null;
    return (
        <QuickCard href="/sdr/meetings" icon={CalendarCheck} label="Mes RDV" shortcut="V" tile="lime" loading={isPending}>
            {!rdv ? (
                <Caption>Ouvrir mes RDV</Caption>
            ) : next && date ? (
                <span className="flex items-center gap-2.5">
                    {/* The day as a calendar leaf; the line beside it says it in words. */}
                    <span className="flex h-11 w-10 shrink-0 flex-col overflow-hidden rounded-[10px] bg-surface text-center shadow-edge" aria-hidden>
                        <span className="bg-success-soft text-[11px] font-semibold leading-4 text-success-ink">
                            {date.toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}
                        </span>
                        <span className="grid flex-1 place-items-center text-[16px] font-semibold leading-none text-ink tabular-nums">{date.getDate()}</span>
                    </span>
                    <span className="min-w-0 flex-1" title={[next.name, next.company].filter(Boolean).join(", ")}>
                        <span className="block truncate text-[13px] font-semibold leading-5 text-ink">{next.name}</span>
                        <span className="block truncate text-[12px] leading-4 text-ink-3 tabular-nums">{whenLabel(next.at)}</span>
                        {rdv.upcoming > 1 && <span className="sr-only">, {rdv.upcoming} RDV à venir</span>}
                    </span>
                </span>
            ) : (
                <>
                    <Headline>Aucun à venir</Headline>
                    <Caption>Voir les RDV passés</Caption>
                </>
            )}
        </QuickCard>
    );
}

const DAY_INITIALS = ["L", "M", "M", "J", "V", "S", "D"];

/** The week as bars: past days quiet, today in the brand colour, days to come as a stub. */
function WeekBars({ stats }: { stats: MyStats }) {
    const max = Math.max(1, ...stats.series.map((p) => p.calls));
    return (
        <span className="flex shrink-0 items-end gap-1" aria-hidden>
            {stats.series.map((p, i) => {
                const today = p.key === stats.today;
                return (
                    <span key={p.key} className="flex w-2.5 flex-col items-center gap-1">
                        <span className="flex h-9 w-full items-end">
                            <span
                                className={cn(
                                    "w-full rounded-[3px] transition-[height] duration-500 motion-reduce:transition-none",
                                    EASE,
                                    today ? "bg-primary" : p.calls > 0 ? "bg-ink-4/60" : "bg-surface-3",
                                )}
                                style={{ height: p.calls > 0 ? `${Math.max(12, (p.calls / max) * 100)}%` : 3 }}
                            />
                        </span>
                        <span className={cn("text-[10px] leading-none", today ? "font-semibold text-ink" : "text-ink-3")}>{DAY_INITIALS[i]}</span>
                    </span>
                );
            })}
        </span>
    );
}

function StatsCard() {
    const { data, isPending } = useMyStats("week");
    const calls = Math.round(useCountUp(data?.current.calls ?? 0));
    const change = data && data.previous.calls > 0 ? Math.round(percentChange(data.current.calls, data.previous.calls) ?? 0) : null;
    return (
        <QuickCard href="/sdr/stats" icon={BarChart3} label="Mes stats" shortcut="S" tile="blue" loading={isPending}>
            {!data ? (
                <Caption>Ouvrir mes statistiques</Caption>
            ) : (
                <span className="flex items-end justify-between gap-2">
                    <span className="min-w-0">
                        <span className="flex items-center gap-2">
                            <Figure>{calls.toLocaleString("fr-FR")}</Figure>
                            {/* A narrow pane keeps the figure and the bars. */}
                            {change !== null && (
                                <span className="hidden @[190px]:inline-flex" title="Par rapport au même moment la semaine dernière">
                                    <DeltaChip value={change} />
                                </span>
                            )}
                        </span>
                        <Caption>
                            {data.current.calls === 1 ? "appel" : "appels"}
                            <span className="hidden @[190px]:inline">, {data.current.meetings} RDV</span>
                            <span className="sr-only"> cette semaine</span>
                        </Caption>
                    </span>
                    <WeekBars stats={data} />
                </span>
            )}
        </QuickCard>
    );
}

// ── Doors ────────────────────────────────────────────────────────────────────

type Door = { href: string; label: string; icon: LucideIcon; count?: number; countLabel?: string };

function DoorLink({ door, className }: { door: Door; className?: string }) {
    const Icon = door.icon;
    return (
        <Link
            href={door.href}
            className={cn(
                "group flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-control px-2 text-[13px] font-medium text-ink-2",
                "transition-[background-color,color,box-shadow,scale] duration-150 hover:bg-surface hover:text-ink active:scale-[0.96] motion-reduce:transition-none",
                EASE,
                FOCUS_RING,
                className,
            )}
        >
            <Icon size={16} strokeWidth={1.75} absoluteStrokeWidth className="hidden shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-ink @[600px]:block" aria-hidden />
            <span className="truncate">{door.label}</span>
            {!!door.count && (
                <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-ink px-1 text-[11px] font-semibold leading-none text-surface tabular-nums">
                    <span aria-hidden>{door.count > 99 ? "99+" : door.count}</span>
                    <span className="sr-only">
                        , {door.count} {door.countLabel}
                    </span>
                </span>
            )}
        </Link>
    );
}

// The cards rise once, when the SDR arrives; closing a prospect brings them back at once.
let arrived = false;

export function QuickAccess() {
    const router = useRouter();
    const features = useLicenseFeatures();
    const { data: quick } = useQuickAccess();
    const { data: tasksFeed } = useMyTasksFeed();
    const [firstTime] = useState(() => !arrived);
    useEffect(() => {
        arrived = true;
    }, []);

    // R, V, S: outside text fields and dialogs, like the other keys of the screen.
    useEffect(() => {
        const routes: Record<string, string> = { r: "/sdr/callbacks", v: "/sdr/meetings", s: "/sdr/stats" };
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
            // Single keys turned off in the settings (WCAG 2.1.4).
            if (!singleKeyShortcutsOn()) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
            // Open dialogs, and menus (a menu jumps to the item that starts with the letter).
            if (document.querySelector('[aria-modal="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
            const href = routes[e.key.toLowerCase()];
            if (!href) return;
            e.preventDefault();
            router.push(href);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [router]);

    const doors: Door[] = [
        { href: "/sdr/messages", label: "Messages", icon: MessageSquareText, count: quick?.unreadSms, countLabel: plural(quick?.unreadSms ?? 0, "non lu", "non lus") },
        { href: "/sdr/tasks", label: "Tâches", icon: ListTodo, count: urgentTaskCount(tasksFeed), countLabel: "pour aujourd'hui ou en retard" },
        { href: "/sdr/calendar", label: "Calendrier", icon: CalendarDays },
        { href: "/sdr/history", label: "Historique", icon: History },
    // The calendar is the planning seen by the SDR: it goes with staffing (lib/license/gates).
    ].filter((d) => isHrefOpen(d.href, features));

    return (
        <nav aria-label="Accès rapide" className="@container">
            <ul className="grid grid-cols-3 gap-2.5">
                {[CallbacksCard, MeetingsCard, StatsCard].map((Card, i) => (
                    <li
                        key={i}
                        className={cn("min-w-0", firstTime && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:fill-mode-both motion-safe:duration-300")}
                        style={firstTime ? { animationDelay: `${60 + i * 50}ms` } : undefined}
                    >
                        <Card />
                    </li>
                ))}
            </ul>
            {/* 4 px inset around 12 px links: 16 px panel radius. */}
            <ul className={cn("mt-2.5 grid gap-1 rounded-panel bg-surface-3/60 p-1", doors.length === 3 ? "grid-cols-3" : "grid-cols-4")}>
                {doors.map((d) => (
                    <li key={d.href} className="min-w-0">
                        <DoorLink door={d} />
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** One line of pills for the table view, where the list needs the height. */
export function QuickAccessBar() {
    const { data: callbacks } = useCallbacksDue();
    const { data: quick } = useQuickAccess();
    const doors: Door[] = [
        { href: "/sdr/callbacks", label: "Rappels", icon: CalendarClock, count: callbacks?.dueCount, countLabel: "à faire" },
        { href: "/sdr/meetings", label: "Mes RDV", icon: CalendarCheck, count: quick?.rdv.today, countLabel: "aujourd'hui" },
        { href: "/sdr/stats", label: "Mes stats", icon: BarChart3 },
        { href: "/sdr/messages", label: "Messages", icon: MessageSquareText, count: quick?.unreadSms, countLabel: plural(quick?.unreadSms ?? 0, "non lu", "non lus") },
    ];
    return (
        <nav aria-label="Accès rapide" className="@container">
            <ul className="flex flex-wrap gap-1.5">
                {doors.map((d) => (
                    <li key={d.href}>
                        <DoorLink door={d} className="border border-transparent bg-surface shadow-edge hover:shadow-edge-hover" />
                    </li>
                ))}
            </ul>
        </nav>
    );
}
