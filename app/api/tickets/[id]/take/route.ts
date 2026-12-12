import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import {
    AuthError,
    NotFoundError,
    requireAuth,
    successResponse,
    withErrorHandler,
} from "@/lib/api-utils";
import { canTakeTicket, type TicketActor } from "@/lib/tickets/permissions";
import { TICKET_DETAIL_INCLUDE, changeTicketStatus, recordHistory } from "@/lib/tickets/service";
import { notifyTicketStatusChanged } from "@/lib/tickets/notifications";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/tickets/[id]/take : « Je prends ».
 *
 * A manager or a developer puts their own name on a ticket nobody owns and the
 * work starts: a ticket still at Nouveau or À faire moves to En cours. One
 * click instead of "ask a manager to assign me, then change the status".
 */
export const POST = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireAuth(request);
    const actor: TicketActor = { id: session.user.id, role: session.user.role as TicketActor["role"] };
    const { id } = await params;

    const existing = await prisma.ticket.findUnique({
        where: { id },
        select: { id: true, number: true, title: true, status: true, validation: true, assigneeId: true, requesterId: true },
    });
    if (!existing) throw new NotFoundError("Ticket introuvable");

    if (!canTakeTicket(actor, existing)) {
        throw new AuthError(
            existing.assigneeId ? "Ce ticket a déjà un responsable" : "Vous ne pouvez pas prendre ce ticket",
            403,
        );
    }

    const starts = existing.status === "NEW" || existing.status === "TODO";

    const ticket = await prisma.$transaction(async (tx) => {
        // Guarded on "still unassigned" so two people clicking at once cannot both win.
        const claimed = await tx.ticket.updateMany({
            where: { id, assigneeId: null },
            data: { assigneeId: actor.id },
        });
        if (claimed.count === 0) throw new AuthError("Ce ticket vient d'être pris par quelqu'un d'autre", 409);

        await recordHistory(tx, id, actor.id, [{ field: "assigneeId", fromValue: null, toValue: actor.id }]);
        if (starts) {
            await changeTicketStatus(tx, { ticket: existing, to: "IN_PROGRESS", actorId: actor.id });
        }
        return tx.ticket.findUniqueOrThrow({ where: { id }, include: TICKET_DETAIL_INCLUDE });
    });

    if (starts) {
        await notifyTicketStatusChanged(ticket, "IN_PROGRESS", actor.id, session.user.name || "Un utilisateur", {
            requesterId: existing.requesterId,
            assigneeId: null,
        });
    }

    return successResponse(ticket);
});
