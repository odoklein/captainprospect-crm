import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { querySchema } from "@/lib/sourcing/schemas";
import { toView } from "@/lib/sourcing/watch.server";

// ============================================
// /api/prospects/sourcing/watches — « veilles », shared by the managers.
// GET: every watch with its count of new companies. POST: save the current
// search; the keys of what is already on screen are the baseline, so the
// first run reports only companies that appear after today.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const rows = await prisma.sourcingWatch.findMany({ orderBy: [{ newCount: "desc" }, { createdAt: "desc" }], take: 50 });
    return successResponse(rows.map(toView));
});

const bodySchema = z.object({
    name: z.string().trim().min(1, "Nommez la veille").max(160),
    query: querySchema,
    sources: z.array(z.enum(["gmaps", "annuaire", "apollo"])).min(1),
    cadence: z.enum(["weekly", "monthly"]).default("weekly"),
    sentence: z.string().trim().max(2000).optional(),
    missionId: z.string().optional(),
    baselineKeys: z.array(z.string().max(300)).max(40_000).default([]),
});

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = await validateRequest(request, bodySchema);
    const row = await prisma.sourcingWatch.create({
        data: {
            name: body.name,
            query: body.query as unknown as Prisma.InputJsonValue,
            sources: body.sources,
            cadence: body.cadence,
            sentence: body.sentence || null,
            missionId: body.missionId || null,
            createdById: session.user.id,
            knownKeys: [...new Set(body.baselineKeys)],
            // Baseline taken now: the first scheduled run is one cadence away.
            lastRunAt: body.baselineKeys.length ? new Date() : null,
        },
    });
    return successResponse(toView(row), 201);
});
