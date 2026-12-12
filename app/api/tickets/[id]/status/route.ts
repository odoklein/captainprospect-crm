import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
    AuthError,
    NotFoundError,
    requireAuth,
    successResponse,
    validateRequest,
    withErrorHandler,
} from "@/lib/api-utils";
import { canChangeStatus, type TicketActor } from "@/lib/tickets/permissions";
import { updateStatusSchema } from "@/lib/tickets/schemas";
import { TICKET_DETAIL_INCLUDE, changeTicketStatus } from "@/lib/tickets/service";
import { notifyTicketStatusChanged } from "@/lib/tickets/notifications";

type Params = { params: Promise<{ id: string }> };

// PATCH /api/tickets/[id]/status — MANAGER, or the assigned DEVELOPER
export const PATCH = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireAuth(request);
    const actor: TicketActor = { id: session.user.id, role: session.user.role as TicketActor["role"] };

    const { id } = await params;
    const input = await validateRequest(request, updateStatusSchema);

    const existing = await prisma.ticket.findUnique({
        where: { id },
        select: { id: true, number: true, title: true, status: true, validation: true, assigneeId: true, requesterId: true },
    });
    if (!existing) throw new NotFoundError("Ticket introuvable");

    if (!canChangeStatus(actor, existing)) {
        throw new AuthError("Vous ne pouvez pas modifier le statut de ce ticket", 403);
    }

    // Finishing is one person's call: the checklist of roles is recorded, never
    // waited for. See changeTicketStatus.
    const ticket = await prisma.$transaction(async (tx) => {
        await changeTicketStatus(tx, {
            ticket: existing,
            to: input.status,
            actorId: session.user.id,
            comment: input.comment,
        });
        return tx.ticket.findUniqueOrThrow({ where: { id }, include: TICKET_DETAIL_INCLUDE });
    });

    await notifyTicketStatusChanged(
        ticket,
        input.status,
        session.user.id,
        session.user.name || "Un utilisateur",
        { requesterId: existing.requesterId, assigneeId: existing.assigneeId },
    );

    return successResponse(ticket);
});
