import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { listQueue } from "@/lib/sas/service";

// ============================================
// GET /api/sas/queue — chefs de mission: meetings to listen to (most urgent first,
// with the age of the oldest), « à compléter » still with the SDR, meetings
// without a recording (they cannot enter the sas), second listenings asked for.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    return successResponse(await listQueue(session.user.id));
});
