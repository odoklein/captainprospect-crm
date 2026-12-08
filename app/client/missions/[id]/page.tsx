"use client";

import { use, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "@/components/icons";
import { MissionStudio, type StudioMission } from "@/components/onboarding/mission-studio/MissionStudio";
import "@/components/onboarding/self-service.css";

/** A draft opens its brief; a mission the agency has taken over is read on « Ma campagne ». */
export default function MissionPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const { data: session } = useSession();
    const query = useQuery({
        queryKey: ["client", "mission-brief", session?.user.id, id],
        enabled: Boolean(session?.user.id),
        queryFn: async ({ signal }): Promise<StudioMission> => {
            const response = await fetch(`/api/client/missions/${encodeURIComponent(id)}`, { signal, cache: "no-store" });
            const json = await response.json();
            if (!response.ok || !json.success) throw new Error(json.error || "Impossible de charger cette mission.");
            return json.data;
        },
        retry: 1, refetchOnWindowFocus: false,
    });
    const taken = query.data && !(query.data.status === "DRAFT" && !query.data.isActive);
    useEffect(() => {
        if (taken) router.replace(`/client/portal/campagne?mission=${encodeURIComponent(id)}`);
    }, [taken, id, router]);
    if (query.isPending) return <div className="ss-workspace"><div className="ss-loading" role="status"><p><span className="ss-pulse" aria-hidden />Chargement de votre brief…</p><span /><span /><span /></div></div>;
    if (query.isError) return <div className="ss-workspace"><div className="ss-empty"><p role="alert">{query.error.message}</p><Link className="ss-text-link" href="/client/portal/campagne"><ArrowLeft size={15} aria-hidden />Ma campagne</Link></div></div>;
    const mission = query.data;
    return taken ? null : <MissionStudio mission={mission} />;
}
