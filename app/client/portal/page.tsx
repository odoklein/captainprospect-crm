"use client";

// Client portal home (components/accueil/ClientHomeView).
// Confirmed RDV are live, so the figures are refetched while the tab is visible;
// every other figure is as of the last Monday 06:00 and does not move in between.

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Rocket } from "@/components/icons";
import { Button, ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { LaunchWarmupScreen, type PortalLaunchMission } from "@/components/portal/LaunchWarmupScreen";
import { DailyReportButton } from "@/components/client/DailyReportButton";
import { ClientHomeSkeleton, ClientHomeView } from "@/components/accueil/ClientHomeView";
import type { ClientLetter } from "@/lib/client-portal/letter";
import { GrillePendingCallout } from "@/components/grille/ClientGrilles";

/** Confirmed RDV are the live part: refreshed this often while the tab is visible. */
const LIVE_REFRESH_MS = 90_000;

async function read<T>(url: string, signal: AbortSignal): Promise<T> {
    const res = await fetch(url, { signal, cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Chiffres indisponibles");
    return json.data as T;
}

export default function ClientPortal() {
    const { data: session } = useSession();
    const userId = session?.user?.id;
    const userName = session?.user?.name?.split(" ")[0] ?? "";

    // Kept half an hour: coming back to the home page shows the figures at once.
    const { data: letter, isPending, refetch } = useQuery({
        queryKey: ["client", "letter", userId],
        enabled: !!userId,
        queryFn: ({ signal }) => read<ClientLetter>("/api/client/letter", signal),
        refetchInterval: LIVE_REFRESH_MS,
        refetchOnWindowFocus: true,
        gcTime: 30 * 60_000,
        retry: 1,
    });
    const launch = useQuery({
        queryKey: ["client", "launch-state", userId],
        enabled: !!userId,
        queryFn: ({ signal }) => read<{ missions?: PortalLaunchMission[] }>("/api/portal/launch-state", signal),
        retry: 1,
    });
    const launchMissions = launch.data?.missions ?? [];

    if (isPending || launch.isPending) return <ClientHomeSkeleton />;

    if (launchMissions.length > 0) {
        return (
            <>
                {/* The grille is accepted during the launch phase, before the first call. */}
                <GrillePendingCallout frameClassName="mx-auto max-w-6xl px-4 pt-4 md:px-8 md:pt-8" />
                <LaunchWarmupScreen missions={launchMissions} userName={userName || "Client"} />
            </>
        );
    }

    if (!letter) {
        return (
            <EmptyState
                icon={AlertTriangle}
                title="Vos chiffres n'ont pas pu être chargés"
                description="Réessayez dans un instant."
                action={<Button onClick={() => void refetch()}>Réessayer</Button>}
            />
        );
    }

    if (!letter.hasMission) {
        return (
            <div className="mx-auto w-full max-w-[1200px] space-y-4">
                <PageHeader title={userName ? `Bonjour ${userName}` : "Accueil"} actions={<DailyReportButton />} className="mb-0" />
                <GrillePendingCallout />
                <EmptyState
                    icon={Rocket}
                    title="Préparons votre campagne"
                    description="Indiquez vos objectifs et votre cible. Vos résultats s'afficheront ici dès le lancement."
                    action={<ButtonLink href="/client/portal/campagne">Voir ma campagne</ButtonLink>}
                />
            </div>
        );
    }

    return (
        <>
            <GrillePendingCallout frameClassName="mx-auto mb-4 w-full max-w-[1200px]" />
            <ClientHomeView letter={letter} userName={userName} actions={<DailyReportButton />} />
        </>
    );
}
