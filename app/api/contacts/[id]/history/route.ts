import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { successResponse, requireRole, withErrorHandler } from "@/lib/api-utils";

// GET /api/contacts/[id]/history: who changed what on this contact, newest first
// (AuditEvent rows written by PUT /api/contacts/[id]).
export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    await requireRole(["MANAGER", "SDR", "BUSINESS_DEVELOPER", "BOOKER"], request);
    const { id } = await params;

    const events = await prisma.auditEvent.findMany({
        where: { entityType: "Contact", entityId: id },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, createdAt: true, summary: true, before: true, after: true, actor: { select: { name: true } } },
    });

    return successResponse({
        events: events.map((e) => ({
            id: e.id,
            at: e.createdAt.toISOString(),
            by: e.actor?.name ?? null,
            summary: e.summary,
            before: e.before,
            after: e.after,
        })),
    });
});
