import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    errorResponse,
    requireRole,
    withErrorHandler,
    NotFoundError,
} from '@/lib/api-utils';
import { fetchListReach } from '@/lib/lists/stock-sql';
import { EMPTY_REACH } from '@/lib/lists/stock';
import { listReadiness } from '@/lib/lists/readiness';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { canReadMission } from '@/lib/lists/access';
import { isQueueCooldownEnabled, setQueueCooldownEnabled, QUEUE_COOLDOWN_HOURS } from '@/lib/sdr-queue/cooldown';

// ============================================
// GET /api/lists/[id] - Get list details
// ============================================

export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER', 'CLIENT', 'SDR', 'BUSINESS_DEVELOPER', 'BOOKER'], request);
    const { id } = await params;

    const list = await prisma.list.findUnique({
        where: { id },
        include: {
            mission: {
                select: {
                    id: true,
                    name: true,
                    client: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                },
            },
            commercialInterlocuteur: {
                select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    title: true,
                },
            },
            _count: {
                select: {
                    companies: true,
                },
            },
        },
    });

    if (!list) {
        throw new NotFoundError('Liste introuvable');
    }
    // An SDR, a BD or a client reads only lists of missions they may see.
    if (!(await canReadMission(session.user, list.missionId))) {
        return errorResponse("Vous n'avez pas accès à cette liste", 403);
    }

    const [queueCooldownEnabled, reach, readiness] = await Promise.all([
        isQueueCooldownEnabled(id),
        fetchListReach([id]),
        // Who can see it, or what prevents them: the manager's question only.
        session.user.role === 'MANAGER' ? listReadiness(id) : null,
    ]);
    return successResponse({ ...list, queueCooldownEnabled, reach: reach.get(id) ?? EMPTY_REACH, readiness });
});

// ============================================
// DELETE /api/lists/[id] - Delete list
// ============================================

export const DELETE = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;

    const list = await prisma.list.findUnique({
        where: { id },
        select: {
            name: true,
            missionId: true,
            _count: { select: { companies: true } },
        },
    });
    if (!list) {
        throw new NotFoundError('Liste introuvable');
    }

    // Delete list (cascade will delete companies and contacts)
    await prisma.list.delete({
        where: { id },
    });

    audit(request, session, {
        action: AUDIT_ACTIONS.DELETE,
        entityType: 'List',
        entityId: id,
        summary: `Liste "${list.name}" supprimée — ${list._count.companies} entreprise(s) et leurs contacts en cascade`,
        before: { name: list.name, missionId: list.missionId },
        metadata: { companies: list._count.companies },
    });

    return successResponse({ deleted: true });
});

// ============================================
// PATCH /api/lists/[id] - Update list
// ============================================

export const PATCH = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER'], request);
    const { id } = await params;
    const body = await request.json();

    const { name, type, source, missionId, campaignId, isActive, isArchived, contactsViewEnabled, queueCooldownEnabled } = body;
    let { commercialInterlocuteurId } = body;

    // Several commercials per list: `commercialInterlocuteurIds` is the ordered set
    // (first = primary, shown first to SDRs). It supersedes `commercialInterlocuteurId`.
    let secondaryCommercialIds: string[] | undefined;
    if (body.commercialInterlocuteurIds !== undefined) {
        if (!Array.isArray(body.commercialInterlocuteurIds) || body.commercialInterlocuteurIds.some((v: unknown) => typeof v !== 'string' || !v)) {
            return errorResponse('commercialInterlocuteurIds doit être une liste d’identifiants', 400);
        }
        const ids: string[] = Array.from(new Set(body.commercialInterlocuteurIds as string[]));
        commercialInterlocuteurId = ids[0] ?? null;
        secondaryCommercialIds = ids.slice(1);
    } else if (commercialInterlocuteurId === null) {
        // Clearing the primary clears the whole set.
        secondaryCommercialIds = [];
    }

    // Load current list with mission + client for validation
    const existing = await prisma.list.findUnique({
        where: { id },
        include: {
            mission: {
                select: {
                    id: true,
                    clientId: true,
                },
            },
        },
    });

    if (!existing) {
        return errorResponse('Liste introuvable', 404);
    }

    // If missionId is changing, we will treat the list as moved to another mission.
    // Its strategy belongs to the old mission, and so do its commercials when the client changes too:
    // both are cleared unless the request names new ones.
    let nextMissionId: string | undefined;
    let clientId = existing.mission.clientId;
    if (missionId && missionId !== existing.missionId) {
        const next = await prisma.mission.findUnique({ where: { id: missionId }, select: { clientId: true } });
        if (!next) return errorResponse('Mission introuvable', 404);
        nextMissionId = missionId;
        if (next.clientId !== clientId && commercialInterlocuteurId === undefined) {
            commercialInterlocuteurId = null;
            secondaryCommercialIds = [];
        }
        clientId = next.clientId;
    }

    // Validate commercialInterlocuteurId, if provided (non-null)
    let commercialInterlocuteurConnect:
        | { connect: { id: string } }
        | { disconnect: true }
        | undefined;

    if (commercialInterlocuteurId !== undefined) {
        if (commercialInterlocuteurId === null) {
            commercialInterlocuteurConnect = { disconnect: true };
        } else {
            // Ensure interlocuteur belongs to the same client as the list's mission
            const interlocuteur = await prisma.clientInterlocuteur.findFirst({
                where: {
                    id: commercialInterlocuteurId,
                    clientId,
                },
                select: { id: true },
            });

            if (!interlocuteur) {
                return errorResponse(
                    'Ce commercial n’appartient pas au même client que la mission de cette liste',
                    400
                );
            }

            commercialInterlocuteurConnect = { connect: { id: commercialInterlocuteurId } };
        }
    }

    if (secondaryCommercialIds && secondaryCommercialIds.length > 0) {
        const found = await prisma.clientInterlocuteur.count({
            where: { id: { in: secondaryCommercialIds }, clientId },
        });
        if (found !== secondaryCommercialIds.length) {
            return errorResponse(
                'Un des commerciaux n’appartient pas au même client que la mission de cette liste',
                400
            );
        }
    }

    // Validate and build campaign connect/disconnect
    let campaignConnect:
        | { connect: { id: string } }
        | { disconnect: true }
        | undefined;

    if (campaignId !== undefined) {
        if (campaignId === null || campaignId === '') {
            campaignConnect = { disconnect: true };
        } else {
            const targetMissionId = nextMissionId ?? existing.missionId;
            const camp = await prisma.campaign.findFirst({
                where: { id: campaignId, missionId: targetMissionId },
                select: { id: true },
            });
            if (!camp) {
                return errorResponse(
                    'Cette stratégie n’appartient pas à la même mission que la liste',
                    400
                );
            }
            campaignConnect = { connect: { id: campaignId } };
        }
    } else if (nextMissionId) {
        campaignConnect = { disconnect: true };
    }

    // isActive: use raw SQL so this works even if Prisma client was generated before the column existed
    if (typeof isActive === 'boolean') {
        await prisma.$executeRaw`UPDATE "List" SET "isActive" = ${isActive} WHERE id = ${id}`;
    }

    // isArchived: use raw SQL so this works even if Prisma client was generated before the column existed
    if (typeof isArchived === 'boolean') {
        const archivedAt = isArchived ? new Date() : null;
        await prisma.$executeRaw`UPDATE "List" SET "isArchived" = ${isArchived}, "archivedAt" = ${archivedAt} WHERE id = ${id}`;
    }

    // contactsViewEnabled: toggle commercial portal visibility for this list
    if (typeof contactsViewEnabled === 'boolean') {
        await prisma.$executeRaw`UPDATE "List" SET "contactsViewEnabled" = ${contactsViewEnabled} WHERE id = ${id}`;
    }

    // queueCooldownEnabled: the 24 h pause between two calls on this list's rows (lib/sdr-queue/cooldown.ts)
    if (typeof queueCooldownEnabled === 'boolean') {
        const wasEnabled = await isQueueCooldownEnabled(id);
        if (wasEnabled !== queueCooldownEnabled) {
            await setQueueCooldownEnabled(id, queueCooldownEnabled);
            audit(request, session, {
                action: AUDIT_ACTIONS.UPDATE,
                entityType: 'List',
                entityId: id,
                summary: `Liste "${existing.name}" — pause ${QUEUE_COOLDOWN_HOURS} h entre deux appels ${queueCooldownEnabled ? 'réactivée' : 'désactivée'}`,
                before: { queueCooldownEnabled: wasEnabled },
                after: { queueCooldownEnabled },
            });
        }
    }

    const hasOtherUpdates =
        (name && name !== existing.name) ||
        (type && type !== existing.type) ||
        source !== undefined ||
        nextMissionId ||
        commercialInterlocuteurConnect !== undefined ||
        secondaryCommercialIds !== undefined ||
        campaignConnect !== undefined;

    const includeBlock = {
        mission: {
            select: {
                id: true,
                name: true,
            },
        },
        commercialInterlocuteur: {
            select: {
                id: true,
                firstName: true,
                lastName: true,
                title: true,
            },
        },
        campaign: {
            select: {
                id: true,
                name: true,
                icp: true,
                pitch: true,
                script: true,
                isActive: true,
            },
        },
    } as const;

    let updatedList;
    if (hasOtherUpdates) {
        updatedList = await prisma.list.update({
            where: { id },
            data: {
                ...(name && { name }),
                ...(type && { type }),
                ...(source !== undefined && { source }),
                ...(nextMissionId && { mission: { connect: { id: nextMissionId } } }),
                ...(commercialInterlocuteurConnect && {
                    commercialInterlocuteur: commercialInterlocuteurConnect,
                }),
                ...(secondaryCommercialIds !== undefined && { secondaryCommercialIds }),
                ...(campaignConnect && {
                    campaign: campaignConnect,
                }),
            },
            include: includeBlock,
        });
    } else {
        updatedList = await prisma.list.findUnique({
            where: { id },
            include: includeBlock,
        });
    }

    // Attach isActive from DB when we updated it (client may not have the field in its type yet)
    if (typeof isActive === 'boolean' && updatedList) {
        (updatedList as { isActive?: boolean }).isActive = isActive;
    }

    // Attach isArchived from DB when we updated it
    if (typeof isArchived === 'boolean' && updatedList) {
        (updatedList as { isArchived?: boolean; archivedAt?: Date | null }).isArchived = isArchived;
        (updatedList as { isArchived?: boolean; archivedAt?: Date | null }).archivedAt = isArchived ? new Date() : null;
    }

    // Attach contactsViewEnabled from DB when we updated it
    if (typeof contactsViewEnabled === 'boolean' && updatedList) {
        (updatedList as { contactsViewEnabled?: boolean }).contactsViewEnabled = contactsViewEnabled;
    }

    return successResponse({ ...updatedList!, queueCooldownEnabled: await isQueueCooldownEnabled(id) });
});
