import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { loadPilotageLive } from "@/lib/manager-pilotage/live-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/manager/pilotage/live
 * The « En direct » hero of /manager/pilotage: each SDR's real state (on a
 * call, active, CRM open, silent in a slot…), the missions being worked now,
 * the pulse against the previous working day at the same minute, and the
 * live feed. Today only and bounded: the page polls it every 15 s.
 */
export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    return successResponse(await loadPilotageLive());
});
