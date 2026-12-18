import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { listSdrOutcomes } from "@/lib/sas/service";

// ============================================
// GET /api/sdr/sas — the signed-in SDR's own sas decisions: issue, reason,
// excerpt, advice, and whether a second listening can still be asked.
// Only their meetings; no reviewer, no other SDR, no ranking.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["SDR", "BUSINESS_DEVELOPER"], request);
    return successResponse(await listSdrOutcomes(session.user.id));
});
