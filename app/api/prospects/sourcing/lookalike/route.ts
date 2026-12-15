import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, briefFromReferences, missionReferences, missionTarget, type ReferenceCompany } from "@/lib/sourcing/ai.server";

// ============================================
// /api/prospects/sourcing/lookalike — « Similaires à ».
// GET ?missionId=… : the mission's companies that took a meeting (the best
// accounts to start from). POST: the picked references (and any names typed
// by hand) read by the small model into filters plus what they share.
// ============================================

export const maxDuration = 60;

export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const missionId = request.nextUrl.searchParams.get("missionId");
    if (!missionId) return errorResponse("Choisissez une mission", 400);
    return successResponse(await missionReferences(missionId));
});

const bodySchema = z
    .object({
        missionId: z.string().optional(),
        companyIds: z.array(z.string()).max(30).default([]),
        names: z.array(z.string().trim().min(2).max(200)).max(20).default([]),
    })
    .refine((b) => b.companyIds.length + b.names.length >= 2, "Donnez au moins deux sociétés de référence");

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = await validateRequest(request, bodySchema);
    const target = body.missionId ? await missionTarget(body.missionId) : null;
    let refs: ReferenceCompany[] = [];
    if (body.missionId && body.companyIds.length) {
        const all = await missionReferences(body.missionId, 60);
        const picked = new Set(body.companyIds);
        refs = all.filter((r) => picked.has(r.id));
    }
    refs.push(...body.names.map((n, i) => ({ id: `typed:${i}`, name: n, facts: n })));
    if (refs.length < 2) return errorResponse("Donnez au moins deux sociétés de référence", 400);
    try {
        const brief = await briefFromReferences(refs, { missionText: target?.text, userId: session.user.id });
        return successResponse({ ...brief, references: refs.map((r) => r.name) });
    } catch (e) {
        const f = aiFailure(e);
        return errorResponse(f.message, f.status);
    }
});
