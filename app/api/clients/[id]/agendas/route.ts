// ============================================
// GET   /api/clients/[id]/agendas — the company calendar and each commercial's
// PATCH /api/clients/[id]/agendas — the company calendar
//
// Feeds the "Agendas" panel, in the manager's client drawer and in the client
// portal. A CLIENT account only reaches its own company.
// ============================================

import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NotFoundError, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { audit, AUDIT_ACTIONS } from "@/lib/audit";
import { assertOwnClient } from "@/lib/clients/own-client";
import { toAgendaCommercial } from "@/lib/booking/commercial";
import { optionalBookingUrlSchema } from "@/lib/booking/links";

export const GET = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(["MANAGER", "CLIENT"], request);
    const { id } = await params;
    assertOwnClient(session, id);

    const client = await prisma.client.findUnique({
        where: { id },
        select: {
            bookingUrl: true,
            interlocuteurs: {
                where: session.user.role === "CLIENT" ? { isActive: true } : undefined,
                orderBy: { createdAt: "asc" },
                include: { portalUser: { select: { email: true, isActive: true } } },
            },
        },
    });
    if (!client) throw new NotFoundError("Client introuvable");

    return successResponse({
        companyUrl: client.bookingUrl ?? "",
        commercials: client.interlocuteurs.map((i) => toAgendaCommercial(i, session.user.role)),
    });
});

const patchSchema = z.object({ bookingUrl: optionalBookingUrlSchema });

export const PATCH = withErrorHandler(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) => {
    const session = await requireRole(["MANAGER", "CLIENT"], request);
    const { id } = await params;
    assertOwnClient(session, id);
    const { bookingUrl } = await validateRequest(request, patchSchema);

    await prisma.client.update({ where: { id }, data: { bookingUrl: bookingUrl || null } });

    audit(request, session, {
        action: AUDIT_ACTIONS.UPDATE,
        entityType: "Client",
        entityId: id,
        summary: bookingUrl ? "Lien d’agenda de l’entreprise modifié" : "Lien d’agenda de l’entreprise retiré",
    });

    return successResponse({ companyUrl: bookingUrl });
});
