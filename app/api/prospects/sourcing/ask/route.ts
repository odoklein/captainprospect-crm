import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, askKnown, askWeb } from "@/lib/sourcing/ai.server";
import { aiColumnSchema, leadSchema } from "@/lib/sourcing/schemas";
import type { AiCell } from "@/lib/sourcing/types";

// ============================================
// POST /api/prospects/sourcing/ask — one AI column for a few companies.
// « web » columns: one web search per company, read one after the other
// (the OpenAI web_search quota refuses bursts); the page keeps the count
// against the search's cap. « known » columns: one cheap call, no web.
// ============================================

export const maxDuration = 300;

const bodySchema = z.object({
    column: aiColumnSchema,
    leads: z.array(leadSchema).min(1).max(20),
});

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const { column, leads } = await validateRequest(request, bodySchema);
    if (column.where === "web" && leads.length > 4) return errorResponse("Quatre sociétés au plus par appel web", 400);
    try {
        if (column.where === "known") return successResponse(await askKnown(leads, column, session.user.id));
        const out: Record<string, AiCell> = {};
        for (const lead of leads) {
            try {
                out[lead.id] = await askWeb(lead, column);
            } catch (e) {
                // One company failing must not lose the others' answers; a dead key stops everything.
                const f = aiFailure(e);
                if (f.status === 402 || f.status === 503) throw e;
                out[lead.id] = { value: null, at: new Date().toISOString(), error: f.message };
            }
        }
        return successResponse(out);
    } catch (e) {
        const f = aiFailure(e);
        return errorResponse(f.message, f.status);
    }
});
