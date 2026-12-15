import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { providersStatus } from "@/lib/sourcing/providers.server";
import { searchSync } from "@/lib/sourcing/run.server";
import { querySchema } from "@/lib/sourcing/schemas";

// ============================================
// POST /api/prospects/sourcing/search — synchronous sources (registry, Apollo).
// Runs every activity × location pair and returns the raw leads plus one
// warning per pair that failed, so a bad city never sinks the whole search.
// ============================================

// A whole-France registry pass is ~100 départements × a few pages.
export const maxDuration = 300;

const bodySchema = z.object({
    source: z.enum(["annuaire", "apollo"]),
    query: querySchema,
});

export const POST = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const { source, query } = await validateRequest(request, bodySchema);

    const status = providersStatus()[source];
    if (!status.configured) return errorResponse(status.reason ?? "Source non configurée", 400);

    const { leads, warnings } = await searchSync(source, query);
    return successResponse({ leads, warnings });
});
