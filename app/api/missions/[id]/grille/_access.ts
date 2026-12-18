import { prisma } from '@/lib/prisma';
import { AuthError, NotFoundError } from '@/lib/api-utils';

/** Roles that may read a mission's grille. */
export const GRILLE_READ_ROLES = ['MANAGER', 'BOOKER', 'CLIENT', 'SDR', 'BUSINESS_DEVELOPER'];

/**
 * Who may see or act on a mission's grille:
 *   - MANAGER / BOOKER: any mission;
 *   - CLIENT: a user of the mission's client. Unlike the mission itself, the grille stays
 *     open while the portal is in launch: it is accepted before the first call;
 *   - SDR / BUSINESS_DEVELOPER: assigned to the mission (they read it before calling).
 */
export async function assertGrilleAccess(missionId: string, user: { id: string; role: string }) {
    const mission = await prisma.mission.findUnique({
        where: { id: missionId },
        select: { clientId: true, sdrAssignments: { select: { sdrId: true } } },
    });
    if (!mission) throw new NotFoundError('Mission introuvable');

    if (user.role === 'CLIENT') {
        const own = await prisma.user.findFirst({ where: { id: user.id, clientId: mission.clientId }, select: { id: true } });
        if (!own) throw new AuthError('Accès non autorisé', 403);
    }
    if (user.role === 'SDR' || user.role === 'BUSINESS_DEVELOPER') {
        if (!mission.sdrAssignments.some((a) => a.sdrId === user.id)) throw new AuthError('Accès non autorisé', 403);
    }
}
