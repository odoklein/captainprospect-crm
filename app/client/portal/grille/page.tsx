"use client";

// Espace client, « Grille »: the written definition of a good meeting for each
// mission, to read and accept (components/grille/GrilleClientPanel). Reached from
// the notification, the banner on the home page and « Ma campagne ». Missions in
// their launch phase are listed: the grille is accepted before the first call.

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ClipboardCheck } from "@/components/icons";
import { Button, EmptyState, PageHeader, Select, Skeleton } from "@/components/ui";
import { useClientGrilles } from "@/components/grille/ClientGrilles";
import { GrilleClientPanel } from "@/components/grille/GrilleClientPanel";

function Grilles() {
    const params = useSearchParams();
    const [pickedId, setPickedId] = useState<string | null>(() => params.get("mission"));
    const query = useClientGrilles();
    const missions = [...(query.data ?? [])].sort((a, b) => Number(Boolean(b.proposed)) - Number(Boolean(a.proposed)));
    const mission = missions.find((m) => m.id === pickedId) ?? missions[0];

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-6 pb-10">
            <PageHeader
                title="Grille"
                subtitle="Ce qu'est un bon RDV pour votre campagne, écrit avec votre cheffe ou chef de mission. Chaque RDV est jugé sur la version en vigueur le jour de l'appel."
                className="mb-0"
                actions={
                    missions.length > 1 && mission ? (
                        <Select
                            className="w-64"
                            value={mission.id}
                            onChange={setPickedId}
                            options={missions.map((m) => ({ value: m.id, label: m.proposed ? `${m.name} · à lire` : m.name }))}
                        />
                    ) : undefined
                }
            />
            {query.isPending ? (
                <div aria-busy="true" aria-label="Chargement de la grille" className="space-y-4">
                    <Skeleton className="h-24 w-full rounded-card" />
                    <Skeleton className="h-96 w-full rounded-card" />
                </div>
            ) : query.isError ? (
                <EmptyState icon={AlertTriangle} title="La grille n'a pas pu être chargée" description={query.error.message} action={<Button onClick={() => void query.refetch()}>Réessayer</Button>} />
            ) : !mission ? (
                <EmptyState
                    icon={ClipboardCheck}
                    title="La grille est en préparation"
                    description="Votre cheffe ou chef de mission la rédige avec vous. Vous serez prévenu ici dès qu'une version sera prête à lire."
                />
            ) : (
                <GrilleClientPanel key={mission.id} missionId={mission.id} missionName={mission.name} />
            )}
        </div>
    );
}

export default function ClientGrillePage() {
    return (
        <Suspense fallback={null}>
            <Grilles />
        </Suspense>
    );
}
