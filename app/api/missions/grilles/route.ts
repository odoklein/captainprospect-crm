import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { successResponse, requireRole, withErrorHandler } from '@/lib/api-utils';
import { isMissionInPortalLaunch } from '@/lib/portal-visibility';

// ============================================
// GET /api/missions/grilles — the client's missions that have a grille to read
// (Espace client, page « Grille »). Unlike /api/missions, missions still in their
// launch phase are listed: the grille is accepted before the first call.
//   [{ id, name, status, inLaunch, proposed: { version, proposedAt } | null,
//      current: { version, acceptedAt, acceptedByName } | null }]
// A draft being written is never shown to the client.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(['CLIENT'], request);
    const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { clientId: true } });
    if (!me?.clientId) return successResponse([]);

    const missions = await prisma.mission.findMany({
        where: {
            clientId: me.clientId,
            grilles: { some: { status: { in: ['PROPOSED', 'ACCEPTED', 'SUPERSEDED'] } } },
        },
        select: {
            id: true,
            name: true,
            status: true,
            portalVisibleAt: true,
            grilles: {
                where: { status: { in: ['PROPOSED', 'ACCEPTED'] } },
                select: { version: true, status: true, proposedAt: true, acceptedAt: true, acceptedByName: true },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    return successResponse(
        missions.map((m) => {
            const proposed = m.grilles.find((g) => g.status === 'PROPOSED');
            const current = m.grilles.find((g) => g.status === 'ACCEPTED');
            return {
                id: m.id,
                name: m.name,
                status: m.status,
                inLaunch: isMissionInPortalLaunch(m),
                proposed: proposed ? { version: proposed.version, proposedAt: proposed.proposedAt?.toISOString() ?? null } : null,
                current: current
                    ? { version: current.version, acceptedAt: current.acceptedAt?.toISOString() ?? null, acceptedByName: current.acceptedByName }
                    : null,
            };
        }),
    );
});
