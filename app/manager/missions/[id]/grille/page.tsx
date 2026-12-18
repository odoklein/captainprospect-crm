import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ArrowLeft } from "@/components/icons";
import { ButtonLink, PageHeader } from "@/components/ui";
import { buildWorkspaceHref } from "@/components/manager/workspace/url";
import { GrilleManagerPanel } from "@/components/grille/GrilleManagerPanel";

/**
 * « Grille » of a mission for the chef de mission (components/grille/GrilleManagerPanel).
 * /manager/missions/<id>?tab=grille lands here. Access: middleware (/manager/* is
 * MANAGER-only) and the grille API, which checks the role again.
 */
export default async function MissionGrillePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const mission = await prisma.mission.findUnique({
        where: { id },
        select: { id: true, name: true, clientId: true, client: { select: { name: true } } },
    });
    if (!mission) notFound();

    const back = buildWorkspaceHref({ client: mission.clientId, mission: mission.id });
    return (
        <div className="mx-auto w-full max-w-[1200px] space-y-6 pb-10">
            <PageHeader
                title={`Grille · ${mission.name}`}
                eyebrow={mission.client.name}
                subtitle="La définition écrite d'un bon RDV pour cette mission, acceptée par le client. Chaque RDV est jugé sur la version en vigueur le jour de l'appel."
                className="mb-0"
                actions={
                    <ButtonLink href={back} variant="secondary" size="sm" leftIcon={<ArrowLeft className="size-4" aria-hidden />}>
                        Retour à la mission
                    </ButtonLink>
                }
            />
            <GrilleManagerPanel missionId={mission.id} />
        </div>
    );
}
