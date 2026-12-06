"use client";

// ============================================
// SDR RAIL — the whole navigation of the SDR space in 72 px.
//
// Five destinations instead of fourteen links. Each icon goes to its main
// page; hovering or focusing it opens a small flyout with the pages it groups
// (Agenda: rappels, RDV, calendrier, planning…), so nothing is out of reach.
// The bottom holds what the shared top bar used to: search (⌘K), the end-of-day
// report when it is due, notifications and the profile menu.
//
// One light pill marks where you are and glides to the next destination, with
// a thin edge light on the rail's border. Alt+1 to Alt+5 jump between the five
// destinations. On short windows (laptops) the rail drops its labels and keeps
// them as tooltips, so nothing at the bottom is cut off.
//
// The rail is also a glance at the day: a ring around the logo fills with
// today's calls against the goal (green on track, amber behind, red late), Agenda
// counts the callbacks due now and Moi the tasks due today or late.
// ============================================

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { LucideIcon } from "@/components/icons";
import { CalendarDays, CheckCircle2, ClipboardCheck, History, MessagesSquare, Phone, Search, UserRound } from "@/components/icons";
import { NotificationBell } from "@/components/ui/NotificationBell";
import { SidebarUserMenu } from "./SidebarUserMenu";
import { useDockItems } from "./FloatingDock";
import { useBrand } from "@/lib/brand/client";
import { useQuery } from "@tanstack/react-query";
import { useSdrPace } from "@/components/sdr/SdrPaceProvider";
import { urgentTaskCount, useMyTasksFeed } from "@/components/sdr/MyTasksButton";
import { cn } from "@/lib/utils";

type RailPage = { href: string; label: string; hint?: string };
type RailGroup = { id: string; label: string; icon: LucideIcon; href: string; pages: RailPage[]; match: string[] };

export const SDR_RAIL: RailGroup[] = [
    {
        id: "appeler",
        label: "Appeler",
        icon: Phone,
        href: "/sdr/action",
        match: ["/sdr/action"],
        pages: [{ href: "/sdr/action", label: "Poste d'appel" }],
    },
    {
        id: "agenda",
        label: "Agenda",
        icon: CalendarDays,
        href: "/sdr/callbacks",
        match: ["/sdr/callbacks", "/sdr/meetings", "/sdr/calendar", "/sdr/planning"],
        pages: [
            { href: "/sdr/callbacks", label: "Rappels" },
            { href: "/sdr/meetings", label: "Mes RDV" },
            { href: "/sdr/calendar", label: "Calendrier" },
            { href: "/sdr/planning", label: "Planning" },
        ],
    },
    {
        id: "messages",
        label: "Messages",
        icon: MessagesSquare,
        href: "/sdr/messages",
        match: ["/sdr/messages", "/sdr/emails", "/sdr/comms"],
        pages: [
            { href: "/sdr/messages", label: "SMS et messages" },
            { href: "/sdr/emails", label: "Emails" },
        ],
    },
    {
        id: "historique",
        label: "Historique",
        icon: History,
        href: "/sdr/history",
        match: ["/sdr/history", "/sdr/appels"],
        pages: [
            { href: "/sdr/history", label: "Mes actions" },
            { href: "/sdr/appels", label: "Mes appels", hint: "Écoute et résumés" },
        ],
    },
    {
        id: "moi",
        label: "Moi",
        icon: UserRound,
        href: "/sdr/tasks",
        match: ["/sdr/tasks", "/sdr/projects", "/sdr/support-technique", "/sdr/settings", "/sdr/notifications"],
        pages: [
            { href: "/sdr/tasks", label: "Mes tâches" },
            { href: "/sdr/projects", label: "Projets" },
            { href: "/sdr/support-technique", label: "Support technique" },
        ],
    },
];

const isIn = (pathname: string, prefixes: string[]) =>
    prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function sdrRailGroupOf(pathname: string): RailGroup | null {
    if (pathname === "/sdr") return SDR_RAIL[0];
    return SDR_RAIL.find((g) => isIn(pathname, g.match)) ?? null;
}

// The rail is dark: rings use its light ink at full strength (3:1 against the rail).
const RING_ON_DARK = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inverse-ink focus-visible:ring-offset-2 focus-visible:ring-offset-inverse";
const ICON_BTN = `relative grid size-11 place-items-center rounded-xl transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none ${RING_ON_DARK}`;

export function SdrRail({
    onSearch,
    report,
}: {
    onSearch: () => void;
    /** End-of-day report: shown once there is a status for today. */
    report?: { visible: boolean; submitted: boolean; mustFill: boolean; onOpen: () => void } | null;
}) {
    const pathname = usePathname();
    const router = useRouter();
    const brand = useBrand();
    const active = sdrRailGroupOf(pathname);
    const activeIndex = active ? SDR_RAIL.findIndex((g) => g.id === active.id) : -1;
    const mark = (brand.companyShortName || brand.name || "S").trim().charAt(0).toUpperCase();
    // A flyout closed with Échap stays closed until the pointer or focus leaves its item (WCAG 1.4.13).
    const [dismissed, setDismissed] = useState<string | null>(null);
    const dockItems = useDockItems();

    // The day at a glance (see the header).
    const { pace } = useSdrPace();
    const goal = pace?.dayQuota ?? 0;
    const done = pace?.callsDone ?? 0;
    const ratio = goal > 0 ? Math.min(1, done / goal) : 0;
    const ringTone = !pace || goal === 0 ? null : pace.goalReached || pace.status === "ON_TRACK" ? "ok" : pace.status === "LATE" ? "late" : "behind";
    const dayLine = goal > 0 ? `${done} appel${done > 1 ? "s" : ""} sur ${goal} aujourd'hui` : done > 0 ? `${done} appel${done > 1 ? "s" : ""} aujourd'hui` : null;
    const { data: callbacks } = useQuery<{ dueCount?: number }>({
        queryKey: ["sdr", "rail", "callbacks-due"],
        queryFn: async () => {
            const res = await fetch("/api/sdr/callbacks/count");
            const json = await res.json();
            return json?.success ? json : {};
        },
        staleTime: 60_000,
        refetchInterval: 2 * 60_000,
    });
    const { data: tasksFeed } = useMyTasksFeed();
    const badges: Record<string, { count: number; sr: string } | undefined> = {
        agenda: callbacks?.dueCount ? { count: callbacks.dueCount, sr: `${callbacks.dueCount} rappel${callbacks.dueCount > 1 ? "s" : ""} à faire maintenant` } : undefined,
        moi: (() => {
            const n = urgentTaskCount(tasksFeed);
            return n ? { count: n, sr: `${n} tâche${n > 1 ? "s" : ""} pour aujourd'hui ou en retard` } : undefined;
        })(),
    };

    // Alt+1 to Alt+5: the five destinations. Read from the physical key so it works
    // on AZERTY (where the digits need Shift); AltGr (Ctrl+Alt) is left alone.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
            const n = /^Digit([1-9])$/.exec(e.code)?.[1];
            const group = n ? SDR_RAIL[Number(n) - 1] : undefined;
            if (!group) return;
            e.preventDefault();
            router.push(group.href);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [router]);

    return (
        <div className="cp-sdr-rail fixed inset-y-0 left-0 z-50 flex w-[72px] flex-col items-center bg-inverse pb-3 pt-3">
            <a
                href="#contenu"
                className="sr-only rounded-lg bg-surface px-3 py-2 text-[14px] font-semibold text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:shadow-overlay focus:outline-none focus:ring-2 focus:ring-focus"
            >
                Aller au contenu
            </a>
            <div data-rail-item className="relative mb-5" data-rail-logo-wrap>
                <Link
                    href="/sdr/action"
                    aria-label={`${brand.productName || brand.name}, poste d'appel${dayLine ? `. ${dayLine}` : ""}`}
                    data-rail-logo
                    className={cn("cp-rail-logo relative grid size-10 place-items-center rounded-xl text-[16px] font-bold text-inverse-ink transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] motion-reduce:transition-none", RING_ON_DARK)}
                >
                    {mark}
                    {ringTone && (
                        <svg className="cp-rail-ring" data-tone={ringTone} viewBox="0 0 52 52" aria-hidden>
                            <rect className="cp-rail-ring-track" x="2" y="2" width="48" height="48" rx="16" pathLength={100} />
                            <rect className="cp-rail-ring-fill" x="2" y="2" width="48" height="48" rx="16" pathLength={100} style={{ strokeDasharray: `${ratio * 100} 100` }} />
                        </svg>
                    )}
                </Link>
                {dayLine && (
                    <span className="cp-rail-tip cp-rail-tip-always" aria-hidden>
                        {dayLine}
                    </span>
                )}
            </div>

            <nav aria-label="Navigation SDR">
                <ul className="cp-rail-list relative flex flex-col items-center gap-1" style={{ "--rail-i": Math.max(activeIndex, 0) } as CSSProperties}>
                    {/* The pill and the edge light are one element each, moved from item to item. */}
                    {activeIndex >= 0 && (
                        <>
                            <span className="cp-rail-pill" aria-hidden />
                            <span className="cp-rail-edge" aria-hidden />
                        </>
                    )}
                    {SDR_RAIL.map((g, i) => {
                        const on = active?.id === g.id;
                        const Icon = g.icon;
                        const closed = dismissed === g.id;
                        const shortcut = `Alt+${i + 1}`;
                        return (
                            <li
                                key={g.id}
                                data-rail-item
                                data-dismissed={closed || undefined}
                                className="group/rail relative z-[1]"
                                onMouseLeave={() => closed && setDismissed(null)}
                                onBlur={(e) => {
                                    if (closed && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDismissed(null);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key !== "Escape" || closed) return;
                                    e.stopPropagation();
                                    setDismissed(g.id);
                                    // Focus inside the flyout goes back to the destination link.
                                    const link = e.currentTarget.querySelector<HTMLElement>("[data-rail-link]");
                                    if (link && link !== document.activeElement) link.focus();
                                }}
                            >
                                <Link
                                    href={g.href}
                                    data-rail-link
                                    aria-current={on ? (pathname === g.href ? "page" : "true") : undefined}
                                    aria-keyshortcuts={shortcut}
                                    className={cn(
                                        "flex h-[58px] w-16 flex-col items-center gap-1 rounded-xl pt-1 transition-[color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] [-webkit-tap-highlight-color:transparent] motion-reduce:transition-none",
                                        RING_ON_DARK,
                                        on ? "text-inverse-ink" : "text-inverse-ink-2 hover:text-inverse-ink",
                                    )}
                                >
                                    <span
                                        className={cn(
                                            "relative grid h-8 w-12 shrink-0 place-items-center rounded-full transition-[background-color,color] duration-200",
                                            on ? "text-inverse" : "group-hover/rail:bg-inverse-raised",
                                        )}
                                        aria-hidden
                                    >
                                        <Icon size={18} strokeWidth={on ? 2 : 1.75} absoluteStrokeWidth />
                                        {badges[g.id] && (
                                            <span className="cp-rail-badge" data-tone={g.id === "agenda" ? "warn" : "info"}>
                                                {badges[g.id]!.count > 9 ? "9+" : badges[g.id]!.count}
                                            </span>
                                        )}
                                    </span>
                                    {badges[g.id] && <span className="sr-only">, {badges[g.id]!.sr}</span>}
                                    <span data-rail-label className={cn("text-[12px] leading-none", on ? "font-semibold" : "font-medium")}>
                                        {g.label}
                                    </span>
                                </Link>

                                {/* Short windows only (labels hidden): the name of a destination without pages. */}
                                {g.pages.length <= 1 && (
                                    <span className="cp-rail-tip" aria-hidden>
                                        {g.label}
                                        <kbd>{`Alt ${i + 1}`}</kbd>
                                    </span>
                                )}

                                {/* Pages of this destination: on hover, and while focus is inside the item. */}
                                {g.pages.length > 1 && (
                                <div
                                    className={cn(
                                        "absolute left-full top-0 z-10 pl-2",
                                        "transition-[opacity,visibility,translate] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                                        closed
                                            ? "invisible -translate-x-1 opacity-0"
                                            : "invisible -translate-x-1 opacity-0 group-hover/rail:visible group-hover/rail:translate-x-0 group-hover/rail:opacity-100 group-focus-within/rail:visible group-focus-within/rail:translate-x-0 group-focus-within/rail:opacity-100",
                                    )}
                                >
                                    <div className="w-64 rounded-panel border border-transparent bg-surface p-2 shadow-overlay">
                                        <p className="flex items-center justify-between px-2.5 pb-1.5 pt-1 text-[12px] font-semibold text-ink-3" aria-hidden>
                                            {g.label}
                                            <kbd className="rounded-md bg-surface-2 px-1.5 py-0.5 font-sans text-[12px] font-medium text-ink-3 tabular-nums">{`Alt ${i + 1}`}</kbd>
                                        </p>
                                        <ul aria-label={`Pages ${g.label}`}>
                                            {g.pages.map((p) => {
                                                const here = pathname === p.href;
                                                return (
                                                    <li key={p.href}>
                                                        <Link
                                                            href={p.href}
                                                            aria-current={here ? "page" : undefined}
                                                            className={cn(
                                                                // 8 px inset in a 16 px panel: 8 px rows.
                                                                "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                                                here ? "bg-primary-50" : "hover:bg-surface-2",
                                                            )}
                                                        >
                                                            <span className={cn("size-1.5 shrink-0 rounded-full", here ? "bg-primary" : "bg-line")} aria-hidden />
                                                            <span className="flex min-w-0 flex-col">
                                                                <span className={cn("text-[14px] leading-tight", here ? "font-semibold text-primary-800" : "font-medium text-ink")}>{p.label}</span>
                                                                {p.hint && <span className="mt-0.5 text-[12px] leading-snug text-ink-3">{p.hint}</span>}
                                                            </span>
                                                        </Link>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </nav>

            <div data-rail-tools className="mt-auto flex flex-col items-center gap-1" role="group" aria-label="Outils">
                {/* What the floating dock used to hold (assistant, ideas, SMS, calls to handle). */}
                {dockItems.map((d) => {
                    const DockIcon = d.icon;
                    return (
                        <button
                            key={d.id}
                            type="button"
                            onClick={d.onClick}
                            aria-label={d.badge ? `${d.label}, ${d.badge}` : d.label}
                            aria-pressed={d.active ?? undefined}
                            title={d.label}
                            className={cn(
                                ICON_BTN,
                                d.active
                                    ? "bg-inverse-ink text-inverse"
                                    : d.tone === "danger"
                                      ? "text-red-300 hover:bg-inverse-raised"
                                      : d.tone === "live"
                                        ? "text-emerald-300 hover:bg-inverse-raised"
                                        : "text-inverse-ink-2 hover:bg-inverse-raised hover:text-inverse-ink",
                            )}
                        >
                            {d.pulse && <span className="absolute inset-1 rounded-xl ring-2 ring-emerald-300/70 motion-safe:animate-pulse" aria-hidden />}
                            <DockIcon size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                            {!!d.badge && (
                                <span
                                    className={cn(
                                        "absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums ring-2 ring-inverse",
                                        d.tone === "danger" ? "bg-red-500 text-white" : "bg-inverse-ink text-inverse",
                                    )}
                                    aria-hidden
                                >
                                    {d.badge > 9 ? "9+" : d.badge}
                                </span>
                            )}
                        </button>
                    );
                })}
                {dockItems.length > 0 && <span className="my-1 h-px w-8 bg-inverse-line" aria-hidden />}
                <button
                    type="button"
                    onClick={onSearch}
                    aria-label="Rechercher"
                    aria-keyshortcuts="Control+K"
                    title="Rechercher (Ctrl K)"
                    className={cn(ICON_BTN, "text-inverse-ink-2 hover:bg-inverse-raised hover:text-inverse-ink")}
                >
                    <Search size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                </button>
                {report?.visible && (
                    <button
                        type="button"
                        onClick={report.onOpen}
                        aria-label={report.submitted ? "Retour de journée envoyé, le modifier" : report.mustFill ? "Retour de journée à faire maintenant" : "Retour de journée"}
                        title="Retour de journée"
                        className={cn(
                            ICON_BTN,
                            report.submitted
                                ? "text-emerald-300 hover:bg-inverse-raised"
                                : report.mustFill
                                  ? "bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
                                  : "text-inverse-ink-2 hover:bg-inverse-raised hover:text-inverse-ink",
                        )}
                    >
                        {report.submitted ? (
                            <CheckCircle2 size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        ) : (
                            <ClipboardCheck size={18} strokeWidth={1.75} absoluteStrokeWidth aria-hidden />
                        )}
                        {report.mustFill && !report.submitted && <span className="absolute right-2 top-2 size-2 rounded-full bg-amber-300 ring-2 ring-inverse" aria-hidden />}
                    </button>
                )}
                <NotificationBell variant="rail" />
                <div className="mt-1.5">
                    <SidebarUserMenu isExpanded={false} placement="right" />
                </div>
            </div>
        </div>
    );
}

/**
 * Top of every SDR page outside the calling screen: the destination and its pages
 * as tabs (Agenda: Rappels, Mes RDV, Calendrier, Planning). Replaces the shared
 * top bar's breadcrumb, so each page keeps a visible title.
 */
export function SdrSectionTabs() {
    const pathname = usePathname();
    const group = sdrRailGroupOf(pathname);
    if (!group || group.id === "appeler") return null;
    const Icon = group.icon;
    return (
        <div className="cp-sdr-section sticky top-0 z-30 flex h-[52px] shrink-0 items-center gap-5 border-b border-line-subtle bg-surface px-5 lg:px-6">
            <p className="flex shrink-0 items-center gap-2 text-[15px] font-semibold text-ink">
                <Icon size={18} strokeWidth={2} absoluteStrokeWidth className="text-ink-3" aria-hidden />
                {group.label}
            </p>
            <nav aria-label={`Pages ${group.label}`} className="flex h-full min-w-0 items-stretch gap-1 overflow-x-auto [scrollbar-width:none]">
                {group.pages.map((p) => {
                    const here = pathname === p.href || pathname.startsWith(`${p.href}/`);
                    return (
                        <Link
                            key={p.href}
                            href={p.href}
                            aria-current={here ? "page" : undefined}
                            className={cn(
                                "relative flex shrink-0 items-center rounded-t-md px-3 text-[14px] transition-colors duration-150",
                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
                                here ? "font-semibold text-ink shadow-[inset_0_-2px_0_var(--ds-ink)]" : "font-medium text-ink-3 hover:text-ink",
                            )}
                        >
                            {p.label}
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
}
