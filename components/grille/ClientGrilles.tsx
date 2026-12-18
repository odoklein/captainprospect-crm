"use client";

// Espace client: which missions have a grille to read (app/api/missions/grilles),
// and the line that says one waits for the client's agreement.

import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck } from "@/components/icons";
import { ButtonLink, Callout } from "@/components/ui";
import { clientGrillePath } from "@/lib/grille/notice";
import { clientGrillesKey, fetchClientGrilles } from "./api";

export function useClientGrilles() {
    const { data: session } = useSession();
    const userId = session?.user?.id;
    return useQuery({
        queryKey: clientGrillesKey(userId),
        enabled: Boolean(userId) && session?.user?.role === "CLIENT",
        queryFn: ({ signal }) => fetchClientGrilles(signal),
        staleTime: 60_000,
        retry: 1,
    });
}

/** « Grille » button for a mission that has one the client can read. Nothing otherwise. */
export function GrilleLinkButton({ missionId }: { missionId: string }) {
    const { data } = useClientGrilles();
    const mission = data?.find((m) => m.id === missionId);
    if (!mission) return null;
    return (
        <ButtonLink href={clientGrillePath(missionId)} variant={mission.proposed ? "primary" : "secondary"} size="sm" leftIcon={<ClipboardCheck className="size-4" aria-hidden />}>
            {mission.proposed ? "Grille à lire" : "Grille"}
        </ButtonLink>
    );
}

/** Shown on the portal pages while a proposed version waits for the client. Nothing otherwise. */
export function GrillePendingCallout({ className, frameClassName }: { className?: string; /** Wrapper, rendered only with the callout. */ frameClassName?: string }) {
    const { data } = useClientGrilles();
    const waiting = (data ?? []).filter((m) => m.proposed);
    if (!waiting.length) return null;
    const first = waiting[0];
    const callout = (
        <Callout
            tone="primary"
            icon={ClipboardCheck}
            className={className}
            title={waiting.length === 1 ? `La grille de ${first.name} attend votre accord` : `${waiting.length} grilles attendent votre accord`}
            action={
                <ButtonLink href={clientGrillePath(first.id)} size="sm">
                    Lire la grille
                </ButtonLink>
            }
        >
            Elle définit ce qu&apos;est un bon RDV pour votre campagne. Une fois acceptée, chaque RDV est jugé sur elle.
        </Callout>
    );
    return frameClassName ? <div className={frameClassName}>{callout}</div> : callout;
}
