import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    requireRole,
    withErrorHandler,
    validateRequest,
} from '@/lib/api-utils';
import { audit, AUDIT_ACTIONS } from '@/lib/audit';
import { assertOwnClient } from '@/lib/clients/own-client';
import { clientCommercialCreateSchema, commercialCreateSchema, toAgendaCommercial } from '@/lib/booking/commercial';

// GET /api/clients/[id]/interlocuteurs
export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER', 'CLIENT'], request);
    const { id } = await params;
    assertOwnClient(session, id);
    const isClient = session.user.role === 'CLIENT';

    const interlocuteurs = await prisma.clientInterlocuteur.findMany({
        where: { clientId: id, ...(isClient && { isActive: true }) },
        orderBy: { createdAt: 'asc' },
    });

    return successResponse(
        isClient ? interlocuteurs.map((i) => toAgendaCommercial(i, session.user.role)) : interlocuteurs
    );
});

// POST /api/clients/[id]/interlocuteurs — a manager, or the client for its own team
export const POST = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER', 'CLIENT'], request);
    const { id } = await params;
    assertOwnClient(session, id);
    const data: import('zod').infer<typeof commercialCreateSchema> = await validateRequest(
        request,
        session.user.role === 'CLIENT' ? clientCommercialCreateSchema : commercialCreateSchema
    );

    const interlocuteur = await prisma.clientInterlocuteur.create({
        data: {
            clientId: id,
            firstName: data.firstName,
            lastName: data.lastName,
            title: data.title || null,
            department: data.department || null,
            territory: data.territory || null,
            emails: (data.emails ?? []) as unknown as any,
            phones: (data.phones ?? []) as unknown as any,
            bookingLinks: (data.bookingLinks ?? []) as unknown as any,
            notes: data.notes || null,
            isActive: data.isActive ?? true,
        },
    });

    audit(request, session, {
        action: AUDIT_ACTIONS.CREATE,
        entityType: 'ClientInterlocuteur',
        entityId: interlocuteur.id,
        summary: `Commercial ${interlocuteur.firstName} ${interlocuteur.lastName} ajouté`,
    });

    return successResponse(toAgendaCommercial(interlocuteur, session.user.role), 201);
});
