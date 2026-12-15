import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, briefFromMission, briefFromText, missionTarget } from "@/lib/sourcing/ai.server";

// ============================================
// POST /api/prospects/sourcing/brief — a sentence (or a mission's brief)
// turned into sourcing filters by the small model. Nothing is searched yet:
// the page shows what was understood and the manager launches.
// ============================================

export const maxDuration = 60;

const bodySchema = z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("text"), text: z.string().trim().min(3, "Décrivez la cible").max(2000), missionId: z.string().optional() }),
    z.object({ mode: z.literal("mission"), missionId: z.string().min(1, "Choisissez une mission") }),
]);

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = await validateRequest(request, bodySchema);
    const target = body.missionId ? await missionTarget(body.missionId) : null;
    if (body.mode === "mission" && !target) return errorResponse("Mission introuvable", 404);
    try {
        const brief =
            body.mode === "mission"
                ? await briefFromMission(target!, session.user.id)
                : await briefFromText(body.text, { missionText: target?.text, userId: session.user.id });
        return successResponse({ ...brief, target: target ? { missionId: target.missionId, missionName: target.missionName, clientName: target.clientName } : null });
    } catch (e) {
        const f = aiFailure(e);
        return errorResponse(f.message, f.status);
    }
});
