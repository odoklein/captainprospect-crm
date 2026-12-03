import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    errorResponse,
    requireRole,
    withErrorHandler,
    NotFoundError,
} from '@/lib/api-utils';

// ============================================
// Mission brief for the SDRs.
//   GET — managers, bookers, and the SDRs / BDs assigned to the mission
//   PUT — managers: { brief: string } (empty string clears it)
// ============================================

const BRIEF_MAX = 20_000;

const SELECT = {
    id: true,
    name: true,
    sdrBrief: true,
    sdrBriefUpdatedAt: true,
    sdrBriefUpdatedBy: { select: { id: true, name: true } },
} as const;

type BriefRow = {
    id: string;
    name: string;
    sdrBrief: string | null;
    sdrBriefUpdatedAt: Date | null;
    sdrBriefUpdatedBy: { id: string; name: string | null } | null;
};

function toPayload(m: BriefRow) {
    return {
        missionId: m.id,
        missionName: m.name,
        brief: m.sdrBrief ?? '',
        updatedAt: m.sdrBriefUpdatedAt?.toISOString() ?? null,
        updatedBy: m.sdrBriefUpdatedBy ? { id: m.sdrBriefUpdatedBy.id, name: m.sdrBriefUpdatedBy.name } : null,
    };
}

export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) => {
    const session = await requireRole(['MANAGER', 'SDR', 'BUSINESS_DEVELOPER', 'BOOKER'], request);
    const { id } = await params;

    const mission = await prisma.mission.findUnique({
        where: { id },
        select: { ...SELECT, sdrAssignments: { select: { sdrId: true } } },
    });
    if (!mission) throw new NotFoundError('Mission introuvable');

    const role = session.user.role;
    if ((role === 'SDR' || role === 'BUSINESS_DEVELOPER') && !mission.sdrAssignments.some((a) => a.sdrId === session.user.id)) {
        return errorResponse('Accès non autorisé', 403);
    }

    return successResponse(toPayload(mission));
});

const putSchema = z.object({ brief: z.string().max(BRIEF_MAX, 'Brief trop long (20 000 caractères max)') });

export const PUT = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return errorResponse(parsed.error.issues[0]?.message ?? 'Brief invalide', 400);

    const exists = await prisma.mission.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new NotFoundError('Mission introuvable');

    const text = parsed.data.brief.replace(/\r\n/g, '\n').trim();
    const mission = await prisma.mission.update({
        where: { id },
        data: {
            sdrBrief: text || null,
            sdrBriefUpdatedAt: new Date(),
            sdrBriefUpdatedById: session.user.id,
        },
        select: SELECT,
    });
    return successResponse(toPayload(mission));
});
