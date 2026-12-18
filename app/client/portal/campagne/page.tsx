"use client";

// Client portal, « Ma campagne »: what was agreed (the brief), what the team
// says (the playbook) and the files, on one page. A client nearly always has one
// mission; the selector only shows when there are several.

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Plus, Target } from "@/components/icons";
import { Button, ButtonLink, Callout, EmptyState, PageHeader, Select, Skeleton } from "@/components/ui";
import { BriefCard, isDraft, MissionCard, type CampaignMission } from "@/components/client/campaign/CampaignCards";
import { CampaignFiles } from "@/components/client/campaign/CampaignFiles";
import { CampaignPlaybook } from "@/components/client/campaign/CampaignPlaybook";
import { GrilleLinkButton } from "@/components/grille/ClientGrilles";

const ORDER = ["ACTIVE", "DRAFT", "PAUSED", "COMPLETED", "ARCHIVED"];

function Campaign() {
    const params = useSearchParams();
    const router = useRouter();
    const { data: session } = useSession();
    // Read once: the address is cleaned below, and Next would drop the note with it.
    const [sent] = useState(() => params.get("sent"));
    const [pickedId, setPickedId] = useState<string | null>(() => params.get("sent") ?? params.get("mission"));
    // The card that just received the brief keeps its transition name only for that landing.
    const [landing, setLanding] = useState(sent);

    useEffect(() => {
        // Older links (signup redirect, e-mails) still open the brief.
        if (params.get("new") === "1") router.replace("/client/missions/new");
    }, [params, router]);

    useEffect(() => {
        if (!sent) return;
        const timer = window.setTimeout(() => setLanding(null), 900);
        const url = new URL(window.location.href);
        url.searchParams.delete("sent");
        window.history.replaceState(window.history.state, "", url.pathname + url.search);
        return () => window.clearTimeout(timer);
    }, [sent]);

    const query = useQuery({
        // MissionStudio writes the brief it just sent under this key.
        queryKey: ["client", "mission-briefs", session?.user.id],
        enabled: Boolean(session?.user.id),
        queryFn: async ({ signal }): Promise<{ client: { name: string }; missions: CampaignMission[] }> => {
            const res = await fetch("/api/client/missions", { signal, cache: "no-store" });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error(json?.error ?? "Réessayez dans un instant.");
            return json.data;
        },
        retry: 1,
    });

    const missions = [...(query.data?.missions ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
    const mission: CampaignMission | undefined = missions.find((m) => m.id === pickedId) ?? missions[0];
    const brief = mission?.brief ? <BriefCard brief={mission.brief} /> : null;

    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-4 pb-10">
            <PageHeader
                title="Ma campagne"
                subtitle="Votre objectif, ce que l'équipe dit en votre nom et vos fichiers."
                className="mb-0"
                actions={mission && (
                    <>
                        {missions.length > 1 && <Select className="w-60" value={mission.id} onChange={setPickedId} options={missions.map((m) => ({ value: m.id, label: m.name }))} />}
                        <GrilleLinkButton missionId={mission.id} />
                        <ButtonLink href="/client/missions/new" variant="secondary" size="sm" leftIcon={<Plus className="size-4" aria-hidden />}>Nouvelle campagne</ButtonLink>
                    </>
                )}
            />

            {sent && <Callout tone="success" title="Votre brief est envoyé">L&apos;équipe le lit et prépare le lancement avec vous.</Callout>}

            {query.isPending ? (
                <div aria-busy="true" aria-label="Chargement de votre campagne" className="space-y-4">
                    <Skeleton className="h-40 w-full rounded-2xl" />
                    <Skeleton className="h-72 w-full rounded-2xl" />
                </div>
            ) : query.isError ? (
                <EmptyState icon={AlertTriangle} title="Votre campagne n'a pas pu être chargée" description={query.error.message} action={<Button onClick={() => void query.refetch()}>Réessayer</Button>} />
            ) : !mission ? (
                <>
                    <EmptyState
                        icon={Target}
                        title="Tout commence par votre brief"
                        description="Décrivez votre objectif, votre cible et votre offre. L'équipe prépare la campagne à partir de là."
                        action={<ButtonLink href="/client/missions/new">Créer ma campagne</ButtonLink>}
                    />
                    <CampaignFiles />
                </>
            ) : (
                <>
                    <MissionCard mission={mission} landing={landing === mission.id} />
                    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                        <div className="min-w-0 space-y-4">
                            {isDraft(mission) ? brief : <CampaignPlaybook key={mission.id} missionId={mission.id} />}
                        </div>
                        <div className="min-w-0 space-y-4">
                            <CampaignFiles />
                            {!isDraft(mission) && brief}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default function ClientCampaignPage() {
    return <Suspense fallback={null}><Campaign /></Suspense>;
}
