import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { successResponse, errorResponse, requireRole, withErrorHandler, validateRequest } from "@/lib/api-utils";
import { audit } from "@/lib/audit";
import { findNumberIssues, fixNumber } from "@/lib/phones/shared";

// GET  /api/lists/[id]/numbers: mobiles with no person behind them, and numbers held
//      by several records of the list (see lib/phones/shared.ts).
// POST /api/lists/[id]/numbers: one decision on one number, applied to the whole list.
export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    await requireRole(["MANAGER"], request);
    const { id } = await params;
    const list = await prisma.list.findUnique({ where: { id }, select: { id: true, name: true, mission: { select: { name: true } } } });
    if (!list) return errorResponse("Liste non trouvée", 404);
    const issues = await findNumberIssues(id);
    return successResponse({ list: { id: list.id, name: list.name, missionName: list.mission.name }, ...issues });
});

const fixSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("unlink"), key: z.string().min(6) }),
    z.object({ action: z.literal("keep"), key: z.string().min(6), holderKind: z.enum(["contact", "company"]), holderId: z.string().min(1) }),
    z.object({ action: z.literal("assign"), key: z.string().min(6), contactId: z.string().min(1) }),
]);

const SUMMARY: Record<z.infer<typeof fixSchema>["action"], string> = {
    unlink: "retiré des numéros secondaires",
    keep: "gardé sur une seule fiche",
    assign: "attribué à un contact",
};

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;
    const fix = await validateRequest(request, fixSchema);

    const result = await fixNumber(id, fix);
    audit(request, session, {
        action: "UPDATE",
        entityType: "List",
        entityId: id,
        summary: `Nettoyage des numéros : ${fix.key} ${SUMMARY[fix.action]} (${result.updated} fiche${result.updated > 1 ? "s" : ""})`,
        metadata: { ...fix },
    });
    // Each contact keeps its own history (« Modifications » on the fiche).
    for (const change of result.contactChanges) {
        audit(request, session, {
            action: "UPDATE",
            entityType: "Contact",
            entityId: change.contactId,
            summary: change.summary,
            before: change.before,
            after: change.after,
            metadata: { listId: id, cleanup: fix.action },
        });
    }
    return successResponse({ updated: result.updated });
});
