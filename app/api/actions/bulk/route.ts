import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { BULK_ACTIONS_MAX } from "@/lib/actions/bulk-limit";
import { createActionSchema, recordAction } from "@/lib/actions/record-action";
import { stampGrilleSafely } from "@/lib/sas/service";

// ============================================
// POST /api/actions/bulk — record several actions in one request (bulk disqualify).
// Same roles and same rules per row as POST /api/actions (lib/actions/record-action).
// One refused row does not stop the others: the answer counts what failed.
// ============================================

const bulkSchema = z.object({ actions: z.array(createActionSchema).min(1).max(BULK_ACTIONS_MAX) });

/** Rows recorded at the same time: each one is a transaction, so the pool keeps room for other users. */
const PARALLEL = 3;

export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["SDR", "MANAGER", "BUSINESS_DEVELOPER", "BOOKER"], request);
    const { actions } = await validateRequest(request, bulkSchema);
    const actor = { id: session.user.id, role: session.user.role };

    let recorded = 0;
    let failed = 0;
    for (let i = 0; i < actions.length; i += PARALLEL) {
        const results = await Promise.allSettled(actions.slice(i, i + PARALLEL).map((data) => recordAction(actor, data)));
        for (const r of results) {
            if (r.status === "fulfilled" && r.value.ok) {
                recorded++;
                if (r.value.action?.result === "MEETING_BOOKED" && !r.value.action?.rebookedAbsent) await stampGrilleSafely(r.value.action.id);
            } else {
                failed++;
                if (r.status === "rejected") console.error("Bulk action failed:", r.reason);
            }
        }
    }
    return successResponse({ recorded, failed });
});
