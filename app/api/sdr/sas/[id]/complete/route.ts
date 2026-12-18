import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { completeMeeting } from "@/lib/sas/service";
import { COMPLETION_NOTE_MAX } from "@/lib/sas/rules";

// ============================================
// POST /api/sdr/sas/[id]/complete — « J'ai complété »: the SDR who booked a
// meeting « à compléter » says, within its working day, what the call back
// confirmed. The meeting goes back to the top of the sas queue.
// ============================================

const schema = z.object({ note: z.string().min(1).max(COMPLETION_NOTE_MAX) });

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["SDR", "BUSINESS_DEVELOPER"], request);
    const { id } = await params;
    const { note } = await validateRequest(request, schema);
    return successResponse(await completeMeeting(id, session.user.id, note));
});
