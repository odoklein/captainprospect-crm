import prisma from "@/lib/prisma";

// Can the SDRs see this list? Same conditions as their queue
// (lib/sdr-queue/load-action-queue.ts): an active mission, a list switched on,
// an active campaign behind it, and somebody assigned. Without this check an
// import looks done while nobody can call a single line of it.

export interface ListReadiness {
    missionId: string;
    missionName: string;
    missionActive: boolean;
    listActive: boolean;
    hasCampaign: boolean;
    sdrs: { id: string; name: string }[];
}

export async function listReadiness(listId: string): Promise<ListReadiness | null> {
    const list = await prisma.list.findUnique({
        where: { id: listId },
        select: {
            isActive: true,
            isArchived: true,
            campaign: { select: { isActive: true } },
            mission: {
                select: {
                    id: true,
                    name: true,
                    isActive: true,
                    campaigns: { where: { isActive: true }, select: { id: true }, take: 1 },
                    sdrAssignments: { where: { sdr: { isActive: true } }, select: { sdr: { select: { id: true, name: true } } } },
                },
            },
        },
    });
    if (!list) return null;
    const { mission } = list;
    return {
        missionId: mission.id,
        missionName: mission.name,
        missionActive: mission.isActive,
        listActive: list.isActive && !list.isArchived,
        hasCampaign: list.campaign ? list.campaign.isActive : mission.campaigns.length > 0,
        sdrs: mission.sdrAssignments.map((a) => a.sdr),
    };
}
