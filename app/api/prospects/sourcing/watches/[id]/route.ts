import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { toView } from "@/lib/sourcing/watch.server";
import type { SourcedLead } from "@/lib/sourcing/types";

// ============================================
// /api/prospects/sourcing/watches/[id]
// GET: the watch with its new companies. PATCH: rename, change cadence, or
// mark the new companies seen. DELETE: stop the watch.
// ============================================

type Ctx = { params: Promise<{ id: string }> };

export const GET = withErrorHandler(async (request: NextRequest, ctx: Ctx) => {
    await requireRole(["MANAGER"], request);
    const { id } = await ctx.params;
    const row = await prisma.sourcingWatch.findUnique({ where: { id } });
    if (!row) return errorResponse("Veille introuvable", 404);
    return successResponse({ ...toView(row), newLeads: (Array.isArray(row.newLeads) ? row.newLeads : []) as unknown as SourcedLead[] });
});

const patchSchema = z.object({
    name: z.string().trim().min(1).max(160).optional(),
    cadence: z.enum(["weekly", "monthly"]).optional(),
    seen: z.literal(true).optional(),
});

export const PATCH = withErrorHandler(async (request: NextRequest, ctx: Ctx) => {
    await requireRole(["MANAGER"], request);
    const { id } = await ctx.params;
    const body = await validateRequest(request, patchSchema);
    const exists = await prisma.sourcingWatch.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return errorResponse("Veille introuvable", 404);
    const row = await prisma.sourcingWatch.update({
        where: { id },
        data: {
            ...(body.name ? { name: body.name } : {}),
            ...(body.cadence ? { cadence: body.cadence } : {}),
            ...(body.seen ? { newLeads: [], newCount: 0 } : {}),
        },
    });
    return successResponse(toView(row));
});

export const DELETE = withErrorHandler(async (request: NextRequest, ctx: Ctx) => {
    await requireRole(["MANAGER"], request);
    const { id } = await ctx.params;
    await prisma.sourcingWatch.deleteMany({ where: { id } });
    return successResponse({ id });
});
