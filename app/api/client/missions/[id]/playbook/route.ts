import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { getClientMission } from "@/lib/onboarding/client-missions";
import type { ClientStrategy } from "@/lib/client-portal/playbook";
import { prisma } from "@/lib/prisma";

/**
 * What the team says on the phone for one of the client's own missions: target,
 * pitch, script and the lists it is used on. getClientMission is the gate (the
 * mission must belong to the client and be open in the portal).
 */
export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["CLIENT"], request);
    const mission = await getClientMission(session.user.id, (await params).id);
    const campaigns = await prisma.campaign.findMany({
        where: { missionId: mission.id, OR: [{ isActive: true }, { assignedLists: { some: { isActive: true, isArchived: false } } }] },
        orderBy: { createdAt: "asc" },
        select: {
            id: true, name: true, icp: true, pitch: true, script: true, rules: true,
            assignedLists: {
                where: { missionId: mission.id, isActive: true, isArchived: false },
                orderBy: { createdAt: "asc" },
                select: { id: true, name: true, _count: { select: { companies: true } } },
            },
        },
    });
    const strategies: ClientStrategy[] = campaigns.map(({ rules, assignedLists, ...campaign }) => {
        // Only the script the team published: drafts and AI versions stay internal.
        const shared = (rules as { scriptCompanion?: { shared?: { content?: string } } } | null)?.scriptCompanion?.shared?.content;
        return { ...campaign, additional: shared ?? "", lists: assignedLists.map((l) => ({ id: l.id, name: l.name, companies: l._count.companies })) };
    });
    return successResponse({ strategies });
});
