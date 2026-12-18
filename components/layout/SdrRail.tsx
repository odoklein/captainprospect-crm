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
// Each page carries the permission of its SDR_NAV entry (lib/navigation/config.ts):
// pages the person may not open are left out, and a destination left with none is
// hidden. While permissions load, every page shows (no flicker for normal users).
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
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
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
import { TopbarTabs, TopbarTitle } from "./Topbar";
import { useDockItems } from "./FloatingDock";
import { useBrand } from "@/lib/brand/client";
import { useCallbacksDue } from "@/components/sdr/home/data";
import { urgentTaskCount, useMyTasksFeed } from "@/components/sdr/MyTasksButton";
import { useSdrPace } from "@/components/sdr/SdrPaceProvider";
import { usePermissions } from "@/lib/permissions/PermissionProvider";
import { isHrefOpen } from "@/lib/navigation/features";
import { useLicenseFeatures } from "@/lib/runtime-config/license";
import { cn } from "@/lib/utils";

/** `permission`: the key of the page's SDR_NAV entry; `roles`: only these roles see it. */
type RailPage = { href: string; label: string; hint?: string; permission: string; roles?: string[] };
type RailGroup = { id: string; label: string; icon: LucideIcon; href: string; pages: RailPage[]; match: string[] };

// Labels match SDR_NAV in lib/navigation/config.ts (the search reads that list).
export const SDR_RAIL: RailGroup[] = [
    {
        id: "appeler",
        label: "Appeler",
        icon: Phone,
        href: "/sdr/action",
        match: ["/sdr/action", "/sdr/lists"],
        pages: [
            { href: "/sdr/action", label: "Poste d'appel", permission: "pages.action" },
            { href: "/sdr/lists", label: "Mes listes", permission: "pages.action" },
        ],
    },
    {
        id: "agenda",
        label: "Agenda",
        icon: CalendarDays,
        href: "/sdr/callbacks",
        match: ["/sdr/callbacks", "/sdr/meetings", "/sdr/calendar", "/sdr/planning"],
        pages: [
            { href: "/sdr/callbacks", label: "Rappels", permission: "pages.action" },
            { href: "/sdr/meetings", label: "Mes RDV", permission: "pages.opportunities" },
            { href: "/sdr/calendar", label: "Calendrier", permission: "pages.action" },
            { href: "/sdr/planning", label: "Planning", permission: "pages.planning" },
        ],
    },
    {
        id: "messages",
        label: "Messages",
        icon: MessagesSquare,
        href: "/sdr/messages",
        match: ["/sdr/messages", "/sdr/emails", "/sdr/comms"],
        pages: [
            { href: "/sdr/messages", label: "SMS", permission: "pages.action" },
            { href: "/sdr/emails", label: "Emails", permission: "pages.email" },
            { href: "/sdr/comms", label: "Équipe", hint: "Discussions avec l'équipe", permission: "pages.action" },
        ],
    },
    {
        id: "historique",
        label: "Historique",
        icon: History,
        href: "/sdr/history",
        match: ["/sdr/history", "/sdr/appels", "/sdr/stats", "/sdr/opportunities"],
        pages: [
            { href: "/sdr/history", label: "Historique", permission: "pages.action" },
            { href: "/sdr/appels", label: "Mes appels", hint: "Écoute et résumés", permission: "pages.action" },
            { href: "/sdr/stats", label: "Mes stats", permission: "pages.action" },
            { href: "/sdr/opportunities", label: "Opportunités", permission: "pages.opportunities", roles: ["BUSINESS_DEVELOPER"] },
        ],
    },
    {
        id: "moi",
        label: "Moi",
        icon: UserRound,
        href: "/sdr/tasks",
        match: ["/sdr/tasks", "/sdr/projects", "/sdr/support-technique", "/sdr/settings", "/sdr/notifications"],
        pages: [
            { href: "/sdr/tasks", label: "Mes tâches", permission: "pages.dashboard" },
            { href: "/sdr/projects", label: "Projets", permission: "pages.projects" },
            { href: "/sdr/support-technique", label: "Support technique", permission: "pages.ticket_requests" },
        ],
    },
];

const isIn = (pathname: string, prefixes: string[]) =>
    prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export function sdrRailGroupOf(pathname: string): RailGroup | null {
    if (pathname === "/sdr") return SDR_RAIL[0];
    return SDR_RAIL.find((g) => isIn(pathname, g.match)) ?? null;
}

/** The calling screen has its own header: no section tabs there (Mes listes does get them). */
export function sdrShowsSectionTabs(pathname: string): boolean {
    const group = sdrRailGroupOf(pathname);
    if (!group) return false;
    return !(pathname === "/sdr" || isIn(pathname, ["/sdr/action"]));
}

/**
 * The rail as this person may use it: pages they lack the permission (or role) for
 * are dropped, a destination left without pages is hidden, and its icon goes to
 * its first remaining page. While permissions load (or if they failed to load)
 * every page shows: the pages check access themselves.
 */
export function useSdrRail(): RailGroup[] {
    const { hasPermission, isLoading, error } = usePermissions();
    const { data: session } = useSession();
    const role = session?.user?.role as string | undefined;
    // The license is known from the first render (root layout), unlike the permissions: a page a
    // switched-off feature closes (planning, calendar without staffing) never shows, not even briefly.
    const features = useLicenseFeatures();
    return useMemo(() => {
        const known = !isLoading && !error;
        return SDR_RAIL.map((g) => {
            const pages = g.pages.filter(
                (p) =>
                    isHrefOpen(p.href, features) &&
                    (!p.roles || (!!role && p.roles.includes(role))) &&
                    (!known || hasPermission(p.permission)),
            );
            const href = pages.some((p) => p.href === g.href) ? g.href : pages[0]?.href ?? g.href;
            return { ...g, pages, href };
        }).filter((g) => g.pages.length > 0);
    }, [hasPermission, isLoading, error, role, features]);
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
    const rail = useSdrRail();
    const activeId = sdrRailGroupOf(pathname)?.id ?? null;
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
    const { data: callbacks } = useCallbacksDue();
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
            const group = n ? rail[Number(n) - 1] : undefined;
            if (!group) return;
            e.preventDefault();
            router.push(group.href);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [router, rail]);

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
                        className="cp-rail-logo relative grid size-8 shrink-0 place-items-center rounded-[10px] text-[14px] font-bold transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus motion-reduce:transition-none"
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
                            <span className="truncate text-[14px] font-semibold leading-5 text-ink">{brand.productName || brand.name}</span>
                            {dayLine && <span className="truncate text-[12px] leading-4 text-ink-3 tabular-nums">{dayLine}</span>}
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
                    {rail.map((g, i) => {
                        const on = activeId === g.id;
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
                                        <kbd className="ml-auto text-[12px] font-medium text-ink-3 tabular-nums opacity-0 transition-opacity duration-150 group-hover/rail:opacity-100" aria-hidden>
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
                                        <div className="w-64 rounded-panel border border-transparent bg-surface p-1.5 shadow-overlay">
                                            <p className="flex items-center justify-between px-2.5 pb-1.5 pt-1.5 text-[12px] font-medium text-ink-3" aria-hidden>
                                                {g.label}
                                                <kbd className="rounded-md bg-surface-2 px-1.5 py-0.5 font-sans text-[12px] font-medium text-ink-3 tabular-nums">{`Alt ${i + 1}`}</kbd>
                                            </p>
                                            <ul aria-label={`Pages ${g.label}`}>
                                                {g.pages.map((p) => {
                                                    const here = pathname === p.href || pathname.startsWith(`${p.href}/`);
                                                    return (
                                                        <li key={p.href}>
                                                            <Link
                                                                href={p.href}
                                                                aria-current={here ? "page" : undefined}
                                                                className={cn(
                                                                    "flex min-h-9 items-center gap-2.5 rounded-[10px] px-2.5 py-2 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus motion-reduce:transition-none",
                                                                    here ? "bg-primary text-primary-fg shadow-edge" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                                                                )}
                                                            >
                                                                <span className="flex min-w-0 flex-col">
                                                                    <span className={cn("text-[14px] leading-5", here ? "font-semibold" : "font-medium")}>{p.label}</span>
                                                                    {p.hint && <span className={cn("text-[12px] leading-4", here ? "text-primary-fg/80" : "text-ink-3")}>{p.hint}</span>}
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
                                !d.active && d.tone === "danger" && "!text-danger-ink",
                                !d.active && d.tone === "live" && "!text-success-ink",
                            )}
                        >
                            {d.pulse && <span className="absolute inset-0.5 rounded-[9px] ring-2 ring-success/70 motion-safe:animate-pulse" aria-hidden />}
                            <span className="cp-nav-icon-wrap" style={d.tone && !d.active ? { color: "inherit" } : undefined}>
                                <DockIcon {...ICON} aria-hidden />
                            </span>
                            <span className={cn("cp-nav-label", open ? "cp-nav-label-visible" : "cp-nav-label-hidden")}>
                                <span className="truncate">{d.label}</span>
                            </span>
                            {!!d.badge && (
                                <span className={cn("cp-nav-badge", !open && "cp-nav-badge-collapsed", d.tone === "danger" && "!bg-danger !text-white")} aria-hidden>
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
                            report.submitted ? "!text-success-ink" : report.mustFill && "!bg-warning-soft !text-warning-ink hover:!bg-warning-soft/80",
                        )}
                    >
                        <span className="cp-nav-icon-wrap relative" style={{ color: "inherit" }}>
                            {report.submitted ? <CheckCircle2 {...ICON} aria-hidden /> : <ClipboardCheck {...ICON} aria-hidden />}
                            {report.mustFill && !report.submitted && !open && (
                                <span className="absolute -right-1 -top-1 size-2 rounded-full bg-warning ring-2 ring-surface-2" aria-hidden />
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
export function SdrSectionTabs({ flush = false }: { flush?: boolean }) {
    const pathname = usePathname();
    const rail = useSdrRail();
    const id = sdrRailGroupOf(pathname)?.id;
    // The visible pages only; a page reached by its address keeps the destination's title.
    const group = rail.find((g) => g.id === id) ?? sdrRailGroupOf(pathname);
    if (!group || !sdrShowsSectionTabs(pathname)) return null;
    return (
        <div className="cp-topbar" data-flush={flush || undefined}>
            <TopbarTitle>{group.label}</TopbarTitle>
            <TopbarTabs
                label={`Pages ${group.label}`}
                tabs={group.pages.map((p) => ({
                    href: p.href,
                    label: p.label,
                    current: pathname === p.href || pathname.startsWith(`${p.href}/`),
                }))}
            />
        </div>
    );
}
