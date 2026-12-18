"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import type { UserRole } from "@prisma/client";
import { SidebarProvider, useSidebar } from "./SidebarProvider";
import { PermissionProvider } from "@/lib/permissions/PermissionProvider";
import { GlobalSidebar, MobileMenuButton } from "./GlobalSidebar";
import { SdrRail, SdrSectionTabs, sdrShowsSectionTabs, useSdrRailOpen } from "./SdrRail";
import { SdrShellProvider } from "./SdrShellContext";
import { CallingWorkspaceNav } from "@/components/sdr/CallingWorkspaceNav";
import { SectionTabs } from "./SectionTabs";
import { ClientSupportTopbarButton } from "@/components/support/ClientSupportTopbarButton";
import { TopbarButton } from "./Topbar";
import { NavSection, getNavByRole } from "@/lib/navigation/config";
import { filterNavByFeatures } from "@/lib/navigation/features";
import { useLicenseFeatures } from "@/lib/runtime-config/license";
import { NotificationBell } from "@/components/ui/NotificationBell";
import { TodayTasksMenu } from "@/components/layout/TodayTasksMenu";
import { TutorialLauncher } from "@/components/tutorials/TutorialLauncher";
import { ChangelogProvider } from "@/components/changelog/ChangelogProvider";
import { ChangelogBanner, ChangelogLauncher } from "@/components/changelog/ChangelogLauncher";
import { FloatingDock, FloatingDockProvider } from "@/components/layout/FloatingDock";
import { Modal, ModalFooter } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { requestOpenProspect } from "@/lib/search/open-prospect";
import { useSdrDailyReport } from "@/components/sdr/useSdrDailyReport";
import { cn } from "@/lib/utils";
import { useMounted } from "@/lib/use-mounted";
import { useOpenedOnce } from "@/lib/use-opened-once";
import { RefreshCw, AlertTriangle, BellRing, CheckCircle2, PhoneCall, Search } from "@/components/icons";
import { useBrand } from "@/lib/brand/client";

// Downloaded the first time they open, then kept mounted (closing animation, typed search).
const GlobalSearchModal = dynamic(() => import("./GlobalSearchModal").then((m) => ({ default: m.GlobalSearchModal })), { ssr: false });
const DailyReportModal = dynamic(() => import("@/components/sdr/DailyReportModal").then((m) => ({ default: m.DailyReportModal })), { ssr: false });

export interface AppLayoutShellProps {
    children: React.ReactNode;
    allowedRoles: UserRole[];
    customNavigation?: NavSection[];
    /** The phone (CallingAppShell): the client and commercial portals never download it. */
    phone?: {
        Provider: React.ComponentType<{ children: React.ReactNode }>;
        /** Inbound call panel, unread SMS: mounted inside the page frame. */
        panels: React.ReactNode;
    };
}

type SdrCallbackAlert = {
    id: string;
    callbackDate: string;
    note?: string | null;
    contact?: {
        id?: string | null;
        firstName?: string | null;
        lastName?: string | null;
        title?: string | null;
        phone?: string | null;
        email?: string | null;
        company?: { id?: string | null; name?: string | null } | null;
    } | null;
    company?: { id?: string | null; name?: string | null; phone?: string | null } | null;
    mission?: {
        id?: string | null;
        name?: string | null;
        client?: { name?: string | null } | null;
    } | null;
};

function callbackAlertName(alert: SdrCallbackAlert): string {
    return (
        [alert.contact?.firstName, alert.contact?.lastName].filter(Boolean).join(" ") ||
        alert.contact?.company?.name ||
        alert.company?.name ||
        "Contact à rappeler"
    );
}

function InnerLayout({
    children,
    allowedRoles,
    customNavigation,
    phone,
}: AppLayoutShellProps) {
    const brand = useBrand();
    const licenseFeatures = useLicenseFeatures();
    const { data: session, status } = useSession();
    const mounted = useMounted();
    const router = useRouter();
    const pathname = usePathname();
    const { isCollapsed, searchOpen, openSearch, closeSearch } = useSidebar();

    const userRole = session?.user?.role as UserRole | undefined;
    const isSdrArea = userRole === "SDR" && pathname.startsWith("/sdr");
    // Memoised: the sidebar and the tabs key their own memos on this array.
    const featureNavigation = useMemo(
        () => filterNavByFeatures(customNavigation || (userRole ? getNavByRole(userRole) : []), licenseFeatures),
        [customNavigation, userRole, licenseFeatures],
    );
    // SDR, booker and BD work in their own shell: a 64 px rail, no shared top bar.
    const sdrShell =
        !!userRole && (["SDR", "BUSINESS_DEVELOPER", "BOOKER"] as string[]).includes(userRole) && pathname.startsWith("/sdr");

    const [railOpen, setRailOpen] = useSdrRailOpen();
    const dailyReport = useSdrDailyReport(isSdrArea);
    const [callbackAlert, setCallbackAlert] = useState<SdrCallbackAlert | null>(null);
    // SDR shell: never forced open; the rail and the cockpit's « Votre journée » card insist instead.
    const reportOpen = (sdrShell ? dailyReport.openedByUser : dailyReport.isOpen) && !callbackAlert;
    const reportOpened = useOpenedOnce(reportOpen);
    const searchOpened = useOpenedOnce(searchOpen);

    // « Rafraîchir »: most pages load their own data, which router.refresh() does not touch.
    // The page is mounted again and every query reloads; the shell (and a call in progress) stays.
    const queryClient = useQueryClient();
    const fetching = useIsFetching() > 0;
    const [refreshKey, setRefreshKey] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    const refreshPage = () => {
        setRefreshing(true);
        setRefreshKey((k) => k + 1);
        void queryClient.invalidateQueries();
        router.refresh();
    };
    useEffect(() => {
        if (!refreshing) return;
        // Done when nothing loads any more; one slow background request does not keep it turning.
        const id = setTimeout(() => setRefreshing(false), fetching ? 4000 : 600);
        return () => clearTimeout(id);
    }, [refreshing, fetching]);

    useEffect(() => {
        if (status === "loading") return;

        if (status === "unauthenticated") {
            router.push("/login");
            return;
        }

        if (status === "authenticated") {
            if (userRole && !allowedRoles.includes(userRole)) {
                router.push("/unauthorized");
            }
        }
    }, [session, status, router, allowedRoles, userRole]);

    useEffect(() => {
        if (!isSdrArea) {
            setCallbackAlert(null);
            return;
        }

        let cancelled = false;

        const checkDueCallbacks = async () => {
            // A hidden tab asks nothing: it checks again as soon as it is shown (below).
            if (document.visibilityState !== "visible") return;
            try {
                // Only the callbacks due in the last ten minutes: the rest of the list is not needed here.
                const now = Date.now();
                const recentWindowMs = 10 * 60 * 1000;
                const due = new URLSearchParams({
                    dateFrom: new Date(now - recentWindowMs).toISOString(),
                    dateTo: new Date(now).toISOString(),
                });
                const res = await fetch(`/api/sdr/callbacks?${due}`, { cache: "no-store" });
                const json = await res.json();
                if (!res.ok || !json.success || !Array.isArray(json.data) || cancelled) return;

                const dueCallbacks = (json.data as SdrCallbackAlert[])
                    .filter((callback) => {
                        if (!callback.callbackDate) return false;
                        const callbackTime = new Date(callback.callbackDate).getTime();
                        if (Number.isNaN(callbackTime)) return false;
                        const elapsed = now - callbackTime;
                        if (elapsed < 0 || elapsed > recentWindowMs) return false;
                        const storageKey = `sdr_callback_alert:${callback.id}:${callback.callbackDate}`;
                        return sessionStorage.getItem(storageKey) !== "shown";
                    })
                    .sort(
                        (a, b) =>
                            new Date(a.callbackDate).getTime() -
                            new Date(b.callbackDate).getTime(),
                    );

                const nextAlert = dueCallbacks[0];
                if (!nextAlert) return;

                sessionStorage.setItem(
                    `sdr_callback_alert:${nextAlert.id}:${nextAlert.callbackDate}`,
                    "shown",
                );
                setCallbackAlert(nextAlert);
            } catch {
                // The callbacks page remains available if background polling fails.
            }
        };

        const handleVisibility = () => {
            if (document.visibilityState === "visible") void checkDueCallbacks();
        };

        void checkDueCallbacks();
        const interval = window.setInterval(checkDueCallbacks, 30_000);
        document.addEventListener("visibilitychange", handleVisibility);

        return () => {
            cancelled = true;
            window.clearInterval(interval);
            document.removeEventListener("visibilitychange", handleVisibility);
        };
    }, [isSdrArea]);

    if (!mounted || status === "loading" || !session) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-surface-2">
                <div className="flex flex-col items-center gap-3">
                    <div className="cp-spinner" />
                    <p className="text-sm text-ink-3 font-medium">Chargement…</p>
                </div>
            </div>
        );
    }

    if (userRole && !allowedRoles.includes(userRole)) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-surface-2">
                <div className="cp-spinner" />
            </div>
        );
    }

    // Entries a switched-off license feature closes are left out of the sidebar, the top-bar
    // tabs and the search alike (the middleware redirects those pages anyway).
    const navigation = featureNavigation;

    const showSdrTabs = sdrShell && sdrShowsSectionTabs(pathname);
    const sdrChildren = sdrShell ? (
        <SdrShellProvider
            value={{
                report:
                    isSdrArea && dailyReport.status
                        ? { required: !!dailyReport.status.required, submitted: !!dailyReport.submitted, due: !!dailyReport.mustFill, open: dailyReport.open }
                        : null,
            }}
        >
            {children}
        </SdrShellProvider>
    ) : (
        <React.Fragment key={refreshKey}>{children}</React.Fragment>
    );

    // Email Hub (manager + SDR, inbox included): sidebar, but the hub owns its
    // padding and scrolling, so no cp-content wrapper
    const isEmailHub =
        pathname.startsWith("/manager/emails") ||
        pathname.startsWith("/sdr/emails");
    // Only the SAS RDV workspace itself owns its scrolling. A prefix match here
    // also caught /manager/rdv-absences, which then rendered inside an
    // overflow-hidden box of fixed height: the page could not scroll and every
    // row below the fold was unreachable.
    const isRdvPage =
        pathname === "/manager/rdv" || pathname.startsWith("/manager/rdv/");
    // Support Technique is a board you work from, not a document you read: it
    // owns its own scrolling so the rows fill the screen instead of sitting
    // under a page-height stack of chrome, capped at 1440px.
    const isTicketBoard =
        pathname === "/manager/tickets" || pathname === "/developer/tickets";
    // The planning board is the same kind of surface: it sizes its rows and
    // columns to the space it gets, so it must get all of it.
    const isPlanningBoard =
        pathname === "/manager/planning" || pathname === "/sdr/planning";
    // The assistant is a chat app: history rail + thread + pinned composer. It keeps the
    // sidebar (closed by default, see SidebarProvider) but no top bar: the chat gets the height.
    const isAssistantChat = pathname === "/manager/assistant";
    // A list, its form and the import. « Numéros » and « Sourcing » are documents, they scroll with the page.
    const isListPage = /^\/manager\/lists\/(?!sourcing$)[^/]+(\/edit)?$/.test(pathname);
    // Calling workspaces: panes edge to edge, each scrolling on its own.
    const isCallWorkspace =
        pathname === "/sdr/focus" || pathname === "/sdr/appels" || pathname === "/manager/appels" ||
        pathname === "/sdr/messages" || pathname === "/manager/messages" ||
        // The manager's working views share the same frame (components/workspace).
        pathname === "/manager/prospection" || pathname === "/manager/lists" || isListPage;

    const fillsScreen =
        isEmailHub || isRdvPage || isTicketBoard || isPlanningBoard || isAssistantChat || isCallWorkspace || (sdrShell && pathname === "/sdr/action");

    // Name of a page the menu does not list: the last readable word of its address, never a record id.
    const rawPage = pathname.split("/").slice(2).filter((part) => part && !/\d/.test(part)).pop()?.replace(/-/g, " ") || "dashboard";
    const pageLabels: Record<string, string> = {
        dashboard: "Tableau de bord",
        prospection: "Appels",
        listing: "Listing",
        missions: "Missions",
        clients: "Clients",
        team: "Performance",
        planning: "Planning",
        projects: "Projets",
        notifications: "Notifications",
        settings: "Paramètres",
        profile: "Mon profil",
        emails: "Email Hub",
        assistant: brand.assistantName,
        agent: brand.agentName,
        appels: "Appels",
        focus: "Mode Focus",
    };
    const currentPage = pageLabels[rawPage.toLowerCase()] || rawPage.charAt(0).toUpperCase() + rawPage.slice(1);

    // « Nouveautés » are for the agency's team, never for its clients.
    const seesChangelog = !!userRole && userRole !== "CLIENT" && userRole !== "COMMERCIAL";

    const layout = (
        <div className={cn("cp-layout", pathname.startsWith("/sdr") && "sdr-studio")}>
            {searchOpened && <GlobalSearchModal open={searchOpen} onClose={closeSearch} navigation={navigation} />}
            {sdrShell ? (
                <SdrRail
                    open={railOpen}
                    onOpenChange={setRailOpen}
                    onSearch={openSearch}
                    report={
                        isSdrArea && dailyReport.status
                            ? { visible: true, submitted: !!dailyReport.submitted, mustFill: !!dailyReport.mustFill, onOpen: dailyReport.open }
                            : null
                    }
                />
            ) : (
                <GlobalSidebar navigation={navigation} />
            )}

            <main
                id="contenu"
                tabIndex={-1}
                className={cn(
                    "cp-main focus:outline-none",
                    // Hovering a collapsed sidebar only peeks it over the page
                    // (it has its own shadow for that): pushing the page aside
                    // on every pass of the pointer reflowed the whole screen.
                    sdrShell ? (railOpen ? "cp-main-rail-open" : "cp-main-rail") : isCollapsed ? "cp-main-collapsed" : "cp-main-expanded",
                    // Full-height SDR pages scroll inside their own panes, never the frame.
                    sdrShell && pathname === "/sdr/action" && "cp-main-fill"
                )}
            >
                {!isAssistantChat && !sdrShell && <header className="cp-topbar" data-flush={fillsScreen || undefined}>
                    <MobileMenuButton />
                    {["/sdr/action", "/sdr/focus", "/sdr/appels"].includes(pathname) ? (
                        <CallingWorkspaceNav />
                    ) : (
                        <SectionTabs navigation={navigation} fallback={currentPage} />
                    )}

                    <div className="cp-topbar-actions">
                        {isSdrArea && dailyReport.status && (
                            <button
                                type="button"
                                onClick={dailyReport.open}
                                className={cn(
                                    "mr-1.5 inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border text-[13px] font-medium transition-colors duration-150",
                                    dailyReport.submitted
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80"
                                        : dailyReport.mustFill
                                          ? "border-amber-300/80 bg-amber-50 text-amber-950 shadow-sm hover:bg-amber-100/90"
                                          : "border-line bg-white text-ink-2 hover:text-ink hover:border-line-strong hover:bg-surface-2",
                                )}
                                title={
                                    dailyReport.submitted
                                        ? "Retour du jour envoyé, cliquez pour le modifier"
                                        : `Retour journée obligatoire à partir de ${dailyReport.status.promptTime}`
                                }
                            >
                                {dailyReport.submitted ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" aria-hidden />
                                ) : dailyReport.mustFill ? (
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" aria-hidden />
                                ) : null}
                                {dailyReport.submitted ? "Retour du jour envoyé" : "Retour journée"}
                            </button>
                        )}
                        {userRole === "MANAGER" && <TodayTasksMenu />}
                        {userRole === "MANAGER" && pathname.startsWith("/manager") && <TutorialLauncher />}
                        <TopbarButton label="Rafraîchir la page" onClick={refreshPage} className="max-sm:hidden">
                            <RefreshCw className={cn(refreshing && "animate-spin motion-reduce:animate-none")} aria-hidden />
                        </TopbarButton>
                        {/* From 1024 px the sidebar's own search field is always on screen. */}
                        {(pathname.startsWith("/sdr") || pathname.startsWith("/manager")) && (
                            <TopbarButton label="Rechercher" aria-haspopup="dialog" aria-expanded={searchOpen} onClick={openSearch} className="lg:hidden">
                                <Search aria-hidden />
                            </TopbarButton>
                        )}
                        {/* Below 1024 px the sidebar, and its « Contacter l'équipe », is folded away. */}
                        {(userRole === "CLIENT" || userRole === "COMMERCIAL") && <ClientSupportTopbarButton />}
                        <ChangelogLauncher />
                        <NotificationBell />
                    </div>
                </header>}
                {!isAssistantChat && !sdrShell && <ChangelogBanner />}
                <div className="cp-call-space shrink-0" aria-hidden />
                {showSdrTabs && <SdrSectionTabs flush={fillsScreen} />}

                {fillsScreen ? (
                    // Email Hub & SAS RDV: fill remaining height, no outer padding wrapper, dedicated inner scroll
                    // SDR shell: no fixed height. <main> is a fixed-height flex column, so flex-1 takes
                    // exactly what the call island spacer and the section tabs leave: a computed height
                    // here overflowed by the spacer's 56 px and let the page scroll into blank space.
                    <div className="flex-1 overflow-hidden flex flex-col min-h-0" style={sdrShell ? undefined : { height: isAssistantChat ? 'calc(100dvh - var(--softphone-dock-h, 0px))' : 'calc(100dvh - var(--cp-topbar-h) - var(--softphone-dock-h, 0px))' }}>

                        {sdrChildren}
                    </div>
                ) : (
                    <div className="cp-content">
                        <div className="max-w-[1680px] 2xl:max-w-[1800px] mx-auto w-full">
                            {sdrChildren}
                        </div>
                    </div>
                )}

                {reportOpened && (
                    <DailyReportModal
                        isOpen={reportOpen}
                        blocking={sdrShell ? false : dailyReport.mustFill}
                        onClose={dailyReport.close}
                        status={dailyReport.status}
                        onSubmitted={dailyReport.markSubmitted}
                    />
                )}

                <Modal
                    isOpen={!!callbackAlert}
                    onClose={() => setCallbackAlert(null)}
                    title="Rappel à faire maintenant"
                    description="L'heure prévue pour ce rappel vient d'arriver."
                    size="sm"
                >
                    {callbackAlert && (
                        <>
                            <div className="rounded-panel bg-warning-soft p-4">
                                <div className="flex items-start gap-3">
                                    <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface text-warning-ink shadow-edge" aria-hidden>
                                        <BellRing size={20} strokeWidth={1.75} absoluteStrokeWidth />
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-[14px] font-semibold text-ink">{callbackAlertName(callbackAlert)}</p>
                                        <p className="mt-0.5 text-[13px] text-ink-2">
                                            {callbackAlert.contact?.company?.name ||
                                                callbackAlert.company?.name ||
                                                callbackAlert.mission?.client?.name ||
                                                "Société non renseignée"}
                                            {callbackAlert.mission?.name ? `, ${callbackAlert.mission.name}` : ""}
                                        </p>
                                        <p className="mt-2 text-[13px] font-semibold text-warning-ink tabular-nums">
                                            Prévu à{" "}
                                            {new Date(callbackAlert.callbackDate).toLocaleTimeString("fr-FR", {
                                                hour: "2-digit",
                                                minute: "2-digit",
                                            })}
                                        </p>
                                    </div>
                                </div>
                                {callbackAlert.note && (
                                    <p className="mt-3 border-t border-warning-line pt-3 text-[13px] text-ink-2">{callbackAlert.note}</p>
                                )}
                            </div>
                            <ModalFooter>
                                <Button variant="ghost" onClick={() => setCallbackAlert(null)}>
                                    Fermer
                                </Button>
                                <Button
                                    variant="primary"
                                    className="gap-2"
                                    onClick={() => {
                                        const alert = callbackAlert;
                                        setCallbackAlert(null);
                                        const companyId = alert.contact?.company?.id ?? alert.company?.id ?? null;
                                        // No société to open: the Rappels board, where the callback is listed.
                                        if (!companyId) {
                                            router.push("/sdr/callbacks");
                                            return;
                                        }
                                        const companyName = alert.contact?.company?.name || alert.company?.name || "Société";
                                        // The calling screen opens it in its pane (at once if already there, else on arrival).
                                        requestOpenProspect({
                                            contactId: alert.contact?.id ?? null,
                                            companyId,
                                            name: callbackAlertName(alert),
                                            firstName: alert.contact?.firstName ?? null,
                                            lastName: alert.contact?.lastName ?? null,
                                            companyName,
                                            title: alert.contact?.title ?? null,
                                            phone: alert.contact?.phone ?? null,
                                            email: alert.contact?.email ?? null,
                                            linkedin: null,
                                            company: { id: companyId, name: companyName, industry: null, website: null, country: null, phone: alert.company?.phone ?? null },
                                            listId: "",
                                            listName: "",
                                            missionId: alert.mission?.id ?? "",
                                            missionName: alert.mission?.name ?? "",
                                            matchedOn: "name",
                                        });
                                        if (pathname !== "/sdr/action") router.push("/sdr/action");
                                    }}
                                >
                                    <PhoneCall size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden />
                                    Ouvrir le rappel
                                </Button>
                            </ModalFooter>
                        </>
                    )}
                </Modal>

                {phone?.panels}
            </main>
            {/* Mode Focus lists the shortcuts in its own rail. */}
            {/* In the SDR shell the rail shows the dock's buttons. */}
            {!sdrShell && <FloatingDock railed={pathname === "/sdr/focus"} />}
        </div>
    );
    return seesChangelog ? <ChangelogProvider>{layout}</ChangelogProvider> : layout;
}

export function AppLayoutShell(props: AppLayoutShellProps) {
    const Phone = props.phone?.Provider ?? React.Fragment;
    return (
        <SidebarProvider>
            <PermissionProvider>
                <Phone>
                    <FloatingDockProvider>
                        <InnerLayout {...props} />
                    </FloatingDockProvider>
                </Phone>
            </PermissionProvider>
        </SidebarProvider>
    );
}

export default AppLayoutShell;
