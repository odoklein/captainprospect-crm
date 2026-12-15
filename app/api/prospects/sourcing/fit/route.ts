import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, missionTarget, scoreFit } from "@/lib/sourcing/ai.server";
import { leadSchema } from "@/lib/sourcing/schemas";

// ============================================
// POST /api/prospects/sourcing/fit — A / B / C score of up to 40 companies
// against the mission's brief (or the search sentence). Small model, no web.
// ============================================

export const maxDuration = 90;

const bodySchema = z
    .object({
        missionId: z.string().optional(),
        target: z.string().trim().max(3000).optional(),
        leads: z.array(leadSchema).min(1).max(40),
    })
    .refine((b) => b.missionId || b.target, "Indiquez une mission ou une cible");

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = await validateRequest(request, bodySchema);
    const mission = body.missionId ? await missionTarget(body.missionId) : null;
    const target = [mission?.text, body.target && `Recherche : ${body.target}`].filter(Boolean).join("\n\n");
    if (!target) return errorResponse("Mission introuvable", 404);
    try {
        return successResponse(await scoreFit(body.leads, target, { userId: session.user.id, missionId: mission?.missionId ?? null }));
    } catch (e) {
        const f = aiFailure(e);
        return errorResponse(f.message, f.status);
    }
});
