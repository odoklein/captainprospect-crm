import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { recordFollowUp } from "@/lib/sas/service";
import { FOLLOW_UP_MESSAGE_MAX, FOLLOW_UPS } from "@/lib/sas/rules";

// ============================================
// POST /api/sas/meetings/[id]/follow-up — chefs de mission: what was done with
// the prospect after a final « non validé ». COURTEOUS_MESSAGE with the message
// as edited (sent by the chef de mission, never by the engine), or HAND_OVER
// (recorded only for now). Once per meeting; who and when are stored.
// ============================================

const schema = z.object({
    followUp: z.enum(FOLLOW_UPS),
    message: z.string().max(FOLLOW_UP_MESSAGE_MAX).nullable().optional(),
});

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;
    const body = await validateRequest(request, schema);
    return successResponse(await recordFollowUp(id, session.user.id, body));
});
