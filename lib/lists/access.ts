// ============================================
// WHO MAY READ A LIST — by the mission it belongs to.
//   MANAGER, BOOKER   → every mission
//   SDR               → missions of their scope (today's planning, or every running
//                        mission with the « changer de mission » permission)
//   BUSINESS_DEVELOPER→ missions they are assigned to
//   CLIENT            → missions of their own client
// Used by GET /api/lists/[id] and GET /api/lists/[id]/companies.
// ============================================

import { prisma } from '@/lib/prisma';
import { getSdrMissionScope } from '@/lib/sdr-today-missions';

export async function canReadMission(
    user: { id: string; role: string; clientId?: string | null },
    missionId: string,
): Promise<boolean> {
    const { id: userId, role } = user;
    if (role === 'MANAGER' || role === 'BOOKER') return true;
    if (role === 'SDR') return (await getSdrMissionScope(userId, role)).includes(missionId);
    if (role === 'BUSINESS_DEVELOPER') {
        const assignment = await prisma.sDRAssignment.findFirst({
            where: { sdrId: userId, missionId },
            select: { id: true },
        });
        return Boolean(assignment);
    }
    if (role === 'CLIENT') {
        if (!user.clientId) return false;
        const mission = await prisma.mission.findUnique({ where: { id: missionId }, select: { clientId: true } });
        return mission?.clientId === user.clientId;
    }
    return false;
}
