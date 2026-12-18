import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { recordReview } from "@/lib/sas/service";
import { ADVICE_MAX, CRITERION_CHECKS, EXCERPT_MAX, NOTE_MAX, SAS_REASONS, SAS_VERDICTS } from "@/lib/sas/rules";

// ============================================
// POST /api/sas/meetings/[id]/review — a chef de mission decides, criterion by criterion.
// Round 1 (first listening) or round 2 (second listening asked by the SDR, by
// someone else than round 1, final): the round is deduced, never sent.
// The rules (lib/sas/rules.ts validateReview) say what a decision must contain.
// ============================================

const schema = z.object({
    verdict: z.enum(SAS_VERDICTS),
    reason: z.enum(SAS_REASONS).nullable().optional(),
    criteria: z
        .array(
            z.object({
                criterionId: z.string().min(1).max(100),
                check: z.enum(CRITERION_CHECKS),
                note: z.string().max(NOTE_MAX).nullable().optional(),
                atSecond: z.number().int().min(0).max(24 * 3600).nullable().optional(),
            }),
        )
        .max(50),
    excerpt: z.string().max(EXCERPT_MAX).nullable().optional(),
    excerptAt: z.number().int().min(0).max(24 * 3600).nullable().optional(),
    advice: z.string().max(ADVICE_MAX).nullable().optional(),
});

export const POST = withErrorHandler(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const session = await requireRole(["MANAGER"], request);
    const { id } = await params;
    const body = await validateRequest(request, schema);
    return successResponse(await recordReview(id, session.user.id, body));
});
