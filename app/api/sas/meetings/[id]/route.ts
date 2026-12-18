import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { getMeetingReview } from "@/lib/sas/service";

// ============================================
// GET /api/sas/meetings/[id] — chefs de mission: the meeting, its recording and
// transcript, the mandatory criteria of the grille version in force on the call
// date, the reviews, the appeal, the deadlines, and whether the viewer may decide.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;
    return successResponse(await getMeetingReview(id, session.user.id));
});
