import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { successResponse, requireRole, withErrorHandler } from "@/lib/api-utils";
import { getSdrMissionScope } from "@/lib/sdr-today-missions";
import { searchProspects } from "@/lib/search/prospects";

// GET /api/search/prospects?q=…&missionId=…&limit=…
// One search over every base the user can work: names (each word) and numbers
// (+33 / 0 ignored, secondary numbers included), contacts and companies.
// Managers search the whole CRM; SDRs search the lists of their missions (the
// ones planned today plus the ones they are assigned to). `missionId` narrows
// to one mission, within that scope.
export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER", "SDR", "BUSINESS_DEVELOPER", "BOOKER"], request);
    const params = new URL(request.url).searchParams;
    const q = params.get("q")?.trim() ?? "";
    const missionId = params.get("missionId") || null;
    const limit = Math.min(Math.max(Number(params.get("limit")) || 20, 1), 50);

    let missionIds: string[] | null = null;
    if (session.user.role !== "MANAGER") {
        const [planned, assigned] = await Promise.all([
            getSdrMissionScope(session.user.id, session.user.role),
            prisma.sDRAssignment.findMany({ where: { sdrId: session.user.id }, select: { missionId: true } }),
        ]);
        missionIds = [...new Set([...planned, ...assigned.map((a) => a.missionId)])];
    }
    if (missionId) missionIds = missionIds ? missionIds.filter((id) => id === missionId) : [missionId];

    const hits = await searchProspects({ q, missionIds, limit });
    return successResponse({ hits });
});
