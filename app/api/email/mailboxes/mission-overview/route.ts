import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole, successResponse, withErrorHandler } from '@/lib/api-utils';

// ============================================
// GET /api/email/mailboxes/mission-overview — managers
// Running missions with the mailbox their SDRs write from, for the
// « Boîte par mission » table of the mailboxes page (set them all in one place;
// the change itself goes through PUT /api/missions/[id] { defaultMailboxId }).
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(['MANAGER', 'DEVELOPER'], request);

    const missions = await prisma.mission.findMany({
        where: { status: { in: ['ACTIVE', 'PAUSED'] } },
        select: {
            id: true,
            name: true,
            status: true,
            defaultMailboxId: true,
            client: { select: { id: true, name: true } },
            _count: { select: { sdrAssignments: true } },
        },
        orderBy: [{ client: { name: 'asc' } }, { name: 'asc' }],
        take: 500,
    });

    return successResponse(
        missions.map((m) => ({
            id: m.id,
            name: m.name,
            status: m.status,
            clientName: m.client?.name ?? null,
            mailboxId: m.defaultMailboxId,
            sdrCount: m._count.sdrAssignments,
        })),
    );
});
