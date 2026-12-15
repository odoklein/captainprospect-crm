import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, findWebSignals } from "@/lib/sourcing/ai.server";
import { leadSchema } from "@/lib/sourcing/schemas";
import type { LeadSignal } from "@/lib/sourcing/types";

// ============================================
// POST /api/prospects/sourcing/signals — web signals (hiring, news) for up
// to 4 companies, one web search each. Free signals (creation date,
// establishments, Maps rating) are computed on the page.
// ============================================

export const maxDuration = 300;

const bodySchema = z.object({ leads: z.array(leadSchema).min(1).max(4) });

export const POST = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const { leads } = await validateRequest(request, bodySchema);
    const out: Record<string, { signals: LeadSignal[]; error?: string }> = {};
    for (const lead of leads) {
        try {
            out[lead.id] = { signals: await findWebSignals(lead) };
        } catch (e) {
            const f = aiFailure(e);
            if (f.status === 402 || f.status === 503) return errorResponse(f.message, f.status);
            out[lead.id] = { signals: [], error: f.message };
        }
    }
    return successResponse(out);
});
