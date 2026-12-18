import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { requestAppeal } from "@/lib/sas/service";

// ============================================
// POST /api/sdr/sas/[id]/appeal — the SDR who booked the meeting asks for a
// second listening of a « non validé », within 5 working days. Once.
// ============================================

const schema = z.object({ comment: z.string().max(1000).nullable().optional() });

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["SDR", "BUSINESS_DEVELOPER"], request);
    const { id } = await params;
    const { comment } = await validateRequest(request, schema);
    return successResponse(await requestAppeal(id, session.user.id, comment), 201);
});
