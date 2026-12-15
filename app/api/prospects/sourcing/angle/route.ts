import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, missionTarget, writeAngles } from "@/lib/sourcing/ai.server";
import { leadSchema } from "@/lib/sourcing/schemas";

// ============================================
// POST /api/prospects/sourcing/angle — the « Accroche » the SDR reads on the
// call screen: one sentence per company from its fit reasons, signals and
// AI answers, tied to the mission's offer. Written at import.
// ============================================

export const maxDuration = 90;

const itemSchema = z.object({
    lead: leadSchema,
    reasons: z.array(z.string().max(200)).max(3).optional(),
    signals: z.array(z.string().max(200)).max(6).optional(),
    answers: z.record(z.string().max(80), z.string().max(400)).optional(),
});

const bodySchema = z
    .object({
        missionId: z.string().optional(),
        target: z.string().trim().max(3000).optional(),
        items: z.array(itemSchema).min(1).max(25),
    })
    .refine((b) => b.missionId || b.target, "Indiquez une mission ou une cible");

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = await validateRequest(request, bodySchema);
    const mission = body.missionId ? await missionTarget(body.missionId) : null;
    const target = [mission?.text, body.target && `Recherche : ${body.target}`].filter(Boolean).join("\n\n");
    if (!target) return errorResponse("Mission introuvable", 404);
    try {
        return successResponse(await writeAngles(body.items, target, { userId: session.user.id, missionId: mission?.missionId ?? null }));
    } catch (e) {
        const f = aiFailure(e);
        return errorResponse(f.message, f.status);
    }
});
