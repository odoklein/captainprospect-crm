import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { errorResponse, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { runWatch } from "@/lib/sourcing/watch.server";

// POST /api/prospects/sourcing/watches/[id]/run — re-run a veille now.
export const maxDuration = 300;

export const POST = withErrorHandler(async (request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
    await requireRole(["MANAGER"], request);
    const { id } = await ctx.params;
    const exists = await prisma.sourcingWatch.findUnique({ where: { id }, select: { id: true } });
    if (!exists) return errorResponse("Veille introuvable", 404);
    return successResponse(await runWatch(id));
});
