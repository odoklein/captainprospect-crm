import { NextRequest } from "next/server";
import { successResponse, requireRole, withErrorHandler } from "@/lib/api-utils";
import { findCallerCandidates } from "@/lib/incoming-calls/caller-lookup";
import { getSdrMissionScope } from "@/lib/sdr-today-missions";
import { explainNotInQueue } from "@/lib/sdr-queue/not-in-queue";

// GET /api/sdr/action-queue/lookup?phone=… — "why is this number not in my queue?"
// Looks the number up across the whole CRM (contact and company numbers,
// secondary ones included) and says why each match is not shown to this SDR.
export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["SDR", "BUSINESS_DEVELOPER", "BOOKER"], request);
    const phone = new URL(request.url).searchParams.get("phone")?.trim() ?? "";
    if (phone.replace(/\D/g, "").length < 6) return successResponse({ hits: [] });

    const candidates = await findCallerCandidates(phone, session.user.id);
    const planned = session.user.role === "SDR" ? await getSdrMissionScope(session.user.id) : null;
    return successResponse({ hits: explainNotInQueue(candidates, planned) });
});
