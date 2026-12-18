"use client";

// Commercial portal home: the same board as the client admin's home
// (components/accueil/ClientHomeView over GET /api/commercial/letter). The
// upcoming RDV are the commercial's own; the invoiced amounts are not shown.

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Rocket } from "@/components/icons";
import { Button, EmptyState, PageHeader } from "@/components/ui";
import { LaunchWarmupScreen, type PortalLaunchMission } from "@/components/portal/LaunchWarmupScreen";
import { ClientHomeSkeleton, ClientHomeView } from "@/components/accueil/ClientHomeView";
import type { ClientLetter } from "@/lib/client-portal/letter";

/** Confirmed RDV are the live part: refreshed this often while the tab is visible. */
const LIVE_REFRESH_MS = 90_000;
const MEETINGS_HREF = "/commercial/portal/meetings";

async function read<T>(url: string, signal: AbortSignal): Promise<T> {
    const res = await fetch(url, { signal, cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error ?? "Chiffres indisponibles");
    return json.data as T;
}

export default function CommercialPortal() {
    const { data: session } = useSession();
    const userId = session?.user?.id;
    const userName = session?.user?.name?.split(" ")[0] ?? "";

    const { data: letter, isPending, refetch } = useQuery({
        queryKey: ["commercial", "letter", userId],
        enabled: !!userId,
        queryFn: ({ signal }) => read<ClientLetter>("/api/commercial/letter", signal),
        refetchInterval: LIVE_REFRESH_MS,
        refetchOnWindowFocus: true,
        gcTime: 30 * 60_000,
        retry: 1,
    });
    const launch = useQuery({
        queryKey: ["commercial", "launch-state", userId],
        enabled: !!userId,
        queryFn: ({ signal }) => read<{ missions?: PortalLaunchMission[] }>("/api/portal/launch-state", signal),
        retry: 1,
    });
    const launchMissions = launch.data?.missions ?? [];

    if (isPending || launch.isPending) return <ClientHomeSkeleton />;

    if (launchMissions.length > 0) {
        return <LaunchWarmupScreen missions={launchMissions} userName={userName || "Commercial"} />;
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
                <PageHeader title={userName ? `Bonjour ${userName}` : "Accueil"} className="mb-0" />
                <EmptyState
                    icon={Rocket}
                    title="La campagne n'a pas encore commencé"
                    description="Vos rendez-vous et les chiffres de la campagne s'afficheront ici dès le lancement."
                />
            </div>
        );
    }

    return <ClientHomeView letter={letter} userName={userName} meetingsHref={MEETINGS_HREF} />;
}
