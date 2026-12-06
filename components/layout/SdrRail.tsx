"use client";

// ============================================
// SDR RAIL — the whole navigation of the SDR space, in the BoardUI floating panel.
//
// Five destinations instead of fourteen links. Closed (60 px, the default) each
// icon goes to its main page and hovering or focusing it opens a small flyout with
// the pages it groups (Agenda: rappels, RDV, calendrier, planning…). Open (260 px)
// the destinations read as labelled rows and the current one lists its pages under
// it. The toggle at the top switches between the two and the choice is remembered.
// The bottom holds what the shared top bar used to: search (⌘K), the end-of-day
// report when it is due, notifications and the profile menu.
//
// Alt+1 to Alt+5 jump between the five destinations. The panel is also a glance at
// the day: a ring around the mark fills with today's calls against the goal (green
// on track, amber behind, red late), Agenda counts the callbacks due now and Moi the
// tasks due today or late.
//
// Panel, rows and pill: BoardUI dashboard sidebar (MIT, (c) 2026 Mertcan Dundar
// Esmergul), restyled in app/globals.css under .cp-sidebar.
// ============================================

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { LucideIcon } from "@/components/icons";
import {
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    Command,
    History,
    MessagesSquare,
    PanelLeftClose,
    PanelLeftOpen,
    Phone,
    Search,
    UserRound,
} from "@/components/icons";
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

const RAIL_OPEN_KEY = "cp:sdr-rail-open";

/** Open or closed SDR rail, remembered per browser. Closed until the first read, so the server and the first paint agree. */
export function useSdrRailOpen(): [boolean, (open: boolean) => void] {
    const [open, setOpenState] = useState(false);
    useEffect(() => {
        try {
            if (window.localStorage.getItem(RAIL_OPEN_KEY) === "1") setOpenState(true);
        } catch {
            // Private mode: the rail simply starts closed.
        }
    }, []);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        try {
            window.localStorage.setItem(RAIL_OPEN_KEY, next ? "1" : "0");
        } catch {
            // Not remembered, still switched.
        }
    };
    return [open, setOpen];
}

const ICON = { size: 20, strokeWidth: 1.75, absoluteStrokeWidth: true } as const;

export function SdrRail({
    open,
    onOpenChange,
    onSearch,
    report,
}: {
    /** Open (260 px, labelled rows) or closed (60 px, icons and flyouts). */
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSearch: () => void;
    /** End-of-day report: shown once there is a status for today. */
    report?: { visible: boolean; submitted: boolean; mustFill: boolean; onOpen: () => void } | null;
}) {
    const pathname = usePathname();
    const router = useRouter();
    const brand = useBrand();
    const active = sdrRailGroupOf(pathname);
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

    const toggle = (
        <button
            type="button"
            onClick={() => onOpenChange(!open)}
            className="cp-collapse-btn"
            aria-label={open ? "Réduire la barre latérale" : "Ouvrir la barre latérale"}
            aria-expanded={open}
            title={open ? "Réduire" : "Ouvrir"}
        >
            {open ? <PanelLeftClose {...ICON} aria-hidden /> : <PanelLeftOpen {...ICON} aria-hidden />}
        </button>
    );

    return (
        <aside
            className={cn("cp-sidebar cp-sdr-rail", open ? "cp-sidebar-expanded" : "cp-sidebar-collapsed cp-sidebar-rail-closed")}
            aria-label="Navigation SDR"
        >
            <a
                href="#contenu"
                className="sr-only rounded-lg bg-surface px-3 py-2 text-[14px] font-semibold text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:shadow-overlay focus:outline-none focus:ring-2 focus:ring-focus"
            >
                Aller au contenu
            </a>

            {/* Header: the mark (with today's ring) and the toggle. */}
            <div className="cp-sidebar-header">
                <div className={cn("cp-rail-mark relative flex min-w-0 items-center gap-2.5", !open && "justify-center")}>
                    <Link
                        href="/sdr/action"
                        aria-label={`${brand.productName || brand.name}, poste d'appel${dayLine ? `. ${dayLine}` : ""}`}
                        className="cp-rail-logo relative grid size-8 shrink-0 place-items-center rounded-[10px] text-[14px] font-bold transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500 motion-reduce:transition-none"
                    >
                        {mark}
                        {ringTone && (
                            <svg className="cp-rail-ring" data-tone={ringTone} viewBox="0 0 52 52" aria-hidden>
                                <rect className="cp-rail-ring-track" x="2" y="2" width="48" height="48" rx="15" pathLength={100} />
                                <rect className="cp-rail-ring-fill" x="2" y="2" width="48" height="48" rx="15" pathLength={100} style={{ strokeDasharray: `${ratio * 100} 100` }} />
                            </svg>
                        )}
                    </Link>
                    {open ? (
                        <span className="flex min-w-0 flex-col" aria-hidden>
                            <span className="truncate text-[14px] font-semibold leading-5 text-[#0a0a0a]">{brand.productName || brand.name}</span>
                            {dayLine && <span className="truncate text-[12px] leading-4 text-[#737373] tabular-nums">{dayLine}</span>}
                        </span>
                    ) : (
                        dayLine && (
                            <span className="cp-tooltip" aria-hidden>
                                <span className="cp-tooltip-inner">{dayLine}</span>
                            </span>
                        )
                    )}
                </div>
                {toggle}
            </div>

            {open ? (
                <button type="button" className="cp-search-trigger" onClick={onSearch} aria-keyshortcuts="Control+K">
                    <Search {...ICON} size={18} aria-hidden />
                    <span className="cp-search-text">Rechercher…</span>
                    <kbd className="cp-kbd">
                        <Command className="w-2.5 h-2.5" aria-hidden />K
                    </kbd>
                </button>
            ) : (
                <button
                    type="button"
                    className="cp-search-trigger-mini"
                    onClick={onSearch}
                    aria-label="Rechercher"
                    aria-keyshortcuts="Control+K"
                    title="Rechercher (Ctrl K)"
                >
                    <Search {...ICON} size={18} aria-hidden />
                </button>
            )}

            <nav className="cp-nav" aria-label="Destinations">
                <ul className="cp-nav-items">
                    {SDR_RAIL.map((g, i) => {
                        const on = active?.id === g.id;
                        const Icon = g.icon;
                        const closed = dismissed === g.id;
                        const shortcut = `Alt+${i + 1}`;
                        const badge = badges[g.id];
                        const showPages = open && on && g.pages.length > 1;
                        return (
                            <li
                                key={g.id}
                                data-dismissed={closed || undefined}
                                className="group/rail relative"
                                onMouseLeave={() => closed && setDismissed(null)}
                                onBlur={(e) => {
                                    if (closed && !e.currentTarget.contains(e.relatedTarget as Node | null)) setDismissed(null);
                                }}
                                onKeyDown={(e) => {
                                    if (open || e.key !== "Escape" || closed) return;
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
                                    aria-label={open ? undefined : g.label}
                                    className={cn("cp-nav-item", on && !showPages && "cp-nav-item-active", showPages && "cp-nav-hub-current")}
                                >
                                    <span className={cn("cp-nav-icon-wrap", on && "cp-nav-icon-active")}>
                                        <Icon {...ICON} strokeWidth={on ? 2 : 1.75} aria-hidden />
                                    </span>
                                    <span className={cn("cp-nav-label", open ? "cp-nav-label-visible" : "cp-nav-label-hidden")}>
                                        <span className="truncate">{g.label}</span>
                                    </span>
                                    {badge && (
                                        <span className={cn("cp-nav-badge", !open && "cp-nav-badge-collapsed")} data-tone={g.id === "agenda" ? "warn" : "info"} aria-hidden>
                                            {badge.count > 9 && !open ? "9+" : badge.count > 99 ? "99+" : badge.count}
                                        </span>
                                    )}
                                    {open && !badge && (
                                        <kbd className="ml-auto text-[11px] font-medium text-[#a3a3a3] tabular-nums opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100" aria-hidden>
                                            {`Alt ${i + 1}`}
                                        </kbd>
                                    )}
                                    {badge && <span className="sr-only">, {badge.sr}</span>}
                                    {/* Closed panel: the name of a destination without pages. */}
                                    {!open && g.pages.length <= 1 && (
                                        <span className="cp-tooltip" aria-hidden>
                                            <span className="cp-tooltip-inner">
                                                {g.label}
                                                <kbd>{`Alt ${i + 1}`}</kbd>
                                            </span>
                                        </span>
                                    )}
                                </Link>

                                {/* Open panel: the current destination lists its pages under it. */}
                                {showPages && (
                                    <div className="cp-nav-children-wrap cp-nav-children-wrap-open">
                                        <ul className="cp-nav-children" aria-label={`Pages ${g.label}`}>
                                            {g.pages.map((p) => {
                                                const here = pathname === p.href || pathname.startsWith(`${p.href}/`);
                                                return (
                                                    <li key={p.href}>
                                                        <Link
                                                            href={p.href}
                                                            aria-current={here ? "page" : undefined}
                                                            title={p.hint}
                                                            className={cn("cp-nav-child", here && "cp-nav-child-active")}
                                                        >
                                                            <span className="truncate">{p.label}</span>
                                                        </Link>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}

                                {/* Closed panel: the pages of this destination, on hover and while focus is inside the item. */}
                                {!open && g.pages.length > 1 && (
                                    <div
                                        className={cn(
                                            "absolute left-full top-0 z-10 pl-3.5",
                                            "transition-[opacity,visibility,translate] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
                                            closed
                                                ? "invisible -translate-x-1 opacity-0"
                                                : "invisible -translate-x-1 opacity-0 group-hover/rail:visible group-hover/rail:translate-x-0 group-hover/rail:opacity-100 group-focus-within/rail:visible group-focus-within/rail:translate-x-0 group-focus-within/rail:opacity-100",
                                        )}
                                    >
                                        <div className="w-64 rounded-2xl border border-black/[0.06] bg-white p-1.5 shadow-[0_16px_40px_-8px_rgb(0_0_0/0.18),0_4px_12px_-2px_rgb(0_0_0/0.08)]">
                                            <p className="flex items-center justify-between px-2.5 pb-1.5 pt-1.5 text-[12px] font-medium text-[#a3a3a3]" aria-hidden>
                                                {g.label}
                                                <kbd className="rounded-md bg-[#f7f7f7] px-1.5 py-0.5 font-sans text-[11px] font-medium text-[#737373] tabular-nums">{`Alt ${i + 1}`}</kbd>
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
                                                                    "flex min-h-9 items-center gap-2.5 rounded-[10px] px-2.5 py-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-500",
                                                                    here ? "bg-gradient-to-b from-[#3b82f6] to-[#2563eb] text-white shadow-[0_0_0_1px_#3b82f6,inset_0_1px_0_rgb(255_255_255/0.25)]" : "text-[#525252] hover:bg-[#f2f2f2] hover:text-[#0a0a0a]",
                                                                )}
                                                            >
                                                                <span className="flex min-w-0 flex-col">
                                                                    <span className={cn("text-[14px] leading-5", here ? "font-semibold" : "font-medium")}>{p.label}</span>
                                                                    {p.hint && <span className={cn("text-[12px] leading-4", here ? "text-white/80" : "text-[#a3a3a3]")}>{p.hint}</span>}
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

            <div className="cp-sidebar-footer" role="group" aria-label="Outils">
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
                            title={open ? undefined : d.label}
                            className={cn(
                                "cp-nav-item",
                                open ? "w-full" : "w-9",
                                d.active && "cp-nav-item-active",
                                !d.active && d.tone === "danger" && "!text-red-600",
                                !d.active && d.tone === "live" && "!text-emerald-600",
                            )}
                        >
                            {d.pulse && <span className="absolute inset-0.5 rounded-[9px] ring-2 ring-emerald-400/70 motion-safe:animate-pulse" aria-hidden />}
                            <span className="cp-nav-icon-wrap" style={d.tone && !d.active ? { color: "inherit" } : undefined}>
                                <DockIcon {...ICON} aria-hidden />
                            </span>
                            <span className={cn("cp-nav-label", open ? "cp-nav-label-visible" : "cp-nav-label-hidden")}>
                                <span className="truncate">{d.label}</span>
                            </span>
                            {!!d.badge && (
                                <span className={cn("cp-nav-badge", !open && "cp-nav-badge-collapsed", d.tone === "danger" && "!bg-red-500 !text-white")} aria-hidden>
                                    {d.badge > 9 && !open ? "9+" : d.badge}
                                </span>
                            )}
                        </button>
                    );
                })}
                {dockItems.length > 0 && <span className={cn("cp-section-divider", "!my-1")} aria-hidden />}
                {report?.visible && (
                    <button
                        type="button"
                        onClick={report.onOpen}
                        aria-label={report.submitted ? "Retour de journée envoyé, le modifier" : report.mustFill ? "Retour de journée à faire maintenant" : "Retour de journée"}
                        title={open ? undefined : "Retour de journée"}
                        className={cn(
                            "cp-nav-item",
                            open ? "w-full" : "w-9",
                            report.submitted ? "!text-emerald-700" : report.mustFill && "!bg-amber-100 !text-amber-900 hover:!bg-amber-200",
                        )}
                    >
                        <span className="cp-nav-icon-wrap relative" style={{ color: "inherit" }}>
                            {report.submitted ? <CheckCircle2 {...ICON} aria-hidden /> : <ClipboardCheck {...ICON} aria-hidden />}
                            {report.mustFill && !report.submitted && !open && (
                                <span className="absolute -right-1 -top-1 size-2 rounded-full bg-amber-500 ring-2 ring-[#f7f7f7]" aria-hidden />
                            )}
                        </span>
                        <span className={cn("cp-nav-label", open ? "cp-nav-label-visible" : "cp-nav-label-hidden")}>
                            <span className="truncate">{report.submitted ? "Retour envoyé" : "Retour de journée"}</span>
                        </span>
                    </button>
                )}
                <div className={cn("flex items-center gap-1", open ? "justify-between" : "flex-col")}>
                    <NotificationBell variant="rail" />
                </div>
                <div className="mt-1 w-full">
                    <SidebarUserMenu isExpanded={open} placement={open ? undefined : "right"} />
                </div>
            </div>
        </aside>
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
