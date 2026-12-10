import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
    successResponse,
    requireRole,
    withErrorHandler,
    NotFoundError,
} from '@/lib/api-utils';
import { listCommercialIds } from '@/lib/lists/commercials';
import { assertOwnClient } from '@/lib/clients/own-client';
import { parseBookingUrl, usableBookingLinks } from '@/lib/booking/links';

// Lightweight endpoint: returns only client bookingUrl + active interlocuteurs
// Used by the SDR drawer to avoid loading the full mission payload
export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(['MANAGER', 'CLIENT', 'SDR', 'BUSINESS_DEVELOPER'], request);
    const { id } = await params;

    const mission = await prisma.mission.findUnique({
        where: { id },
        select: {
            id: true,
            clientId: true,
            defaultInterlocuteurId: true,
            client: {
                select: {
                    bookingUrl: true,
                    interlocuteurs: {
                        where: { isActive: true },
                        orderBy: { createdAt: 'asc' },
                        select: {
                            id: true,
                            firstName: true,
                            lastName: true,
                            title: true,
                            isActive: true,
                            emails: true,
                            phones: true,
                            bookingLinks: true,
                        },
                    },
                },
            },
        },
    });

    if (!mission) {
        throw new NotFoundError('Mission introuvable');
    }
    assertOwnClient(session, mission.clientId);

    const rawInterlocuteurs = mission.client?.interlocuteurs || [];
    const interlocuteurs = rawInterlocuteurs.map((i) => {
        return {
            id: i.id,
            firstName: i.firstName,
            lastName: i.lastName,
            title: i.title ?? undefined,
            isActive: i.isActive,
            emails: Array.isArray(i.emails) ? i.emails : [],
            phones: Array.isArray(i.phones) ? i.phones : [],
            bookingLinks: usableBookingLinks(i.bookingLinks),
        };
    });

    // "Base de données par commercial": with ?companyId=, resolve the commercial owning
    // that company's list (mission default as fallback) — same rule as /api/actions/next,
    // so drawers opened outside the action queue (rappels, historique…) open on that calendar.
    let preferredInterlocuteurIds: string[] = [];
    const companyId = request.nextUrl.searchParams.get('companyId');
    if (companyId) {
        const company = await prisma.company.findUnique({
            where: { id: companyId },
            select: { list: { select: { missionId: true, commercialInterlocuteurId: true, secondaryCommercialIds: true } } },
        });
        if (company?.list?.missionId === id) {
            preferredInterlocuteurIds = listCommercialIds(company.list);
        }
    }
    if (preferredInterlocuteurIds.length === 0 && mission.defaultInterlocuteurId) {
        preferredInterlocuteurIds = [mission.defaultInterlocuteurId];
    }

    return successResponse({
        bookingUrl: parseBookingUrl(mission.client?.bookingUrl),
        interlocuteurs,
        preferredInterlocuteurId: preferredInterlocuteurIds[0] ?? null,
        preferredInterlocuteurIds,
    });
});
