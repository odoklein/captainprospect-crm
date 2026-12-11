import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { OwnershipError, ownershipDb, transferCompanies } from "@/lib/ownership/service";
import { COMPANY_STATUS_LABELS, type CompanyStatus } from "@/lib/ownership/status";

// ============================================
// /api/missions/[id]/portfolio — anti-doublon §6, the SDRs' portfolios.
//   GET   per SDR: companies owned, by status.
//   POST  { toSdrId, fromSdrId?, companyIds? } transfer some companies, or a
//         whole portfolio, to another SDR of the mission. Managers, business
//         developers and the mission's team lead. History, notes, callback dates
//         and individual stats stay as they are (the Actions are not touched).
// ============================================

type Params = { params: Promise<{ id: string }> };

async function canManage(session: { user: { id: string; role: string } }, missionId: string): Promise<boolean> {
    if (session.user.role === "MANAGER" || session.user.role === "BUSINESS_DEVELOPER") return true;
    const mission = await prisma.mission.findUnique({ where: { id: missionId }, select: { teamLeadSdrId: true } });
    return mission?.teamLeadSdrId === session.user.id;
}

export const GET = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole(["MANAGER", "BUSINESS_DEVELOPER", "SDR"], request);
    const { id } = await params;
    if (!(await canManage(session, id))) return NextResponse.json({ success: false, error: "Accès refusé" }, { status: 403 });
    const rows = await prisma.$queryRawUnsafe<Array<{ sdrId: string | null; name: string | null; status: string; n: bigint }>>(
        `SELECT mc."assignedSdrId" AS "sdrId", u.name, mc.status, COUNT(*) AS n
         FROM "MissionCompany" mc LEFT JOIN "User" u ON u.id = mc."assignedSdrId"
         WHERE mc."missionId" = $1
         GROUP BY mc."assignedSdrId", u.name, mc.status`,
        id,
    );
    const bySdr = new Map<string, { sdrId: string | null; name: string; total: number; byStatus: Record<string, number> }>();
    for (const r of rows) {
        const key = r.sdrId ?? "pool";
        const entry = bySdr.get(key) ?? { sdrId: r.sdrId, name: r.sdrId ? r.name ?? "SDR" : "Base commune", total: 0, byStatus: {} };
        entry.total += Number(r.n);
        entry.byStatus[r.status] = (entry.byStatus[r.status] ?? 0) + Number(r.n);
        bySdr.set(key, entry);
    }
    return successResponse({ portfolios: [...bySdr.values()], statusLabels: COMPANY_STATUS_LABELS as Record<CompanyStatus, string> });
});

const transferSchema = z.object({
    toSdrId: z.string().min(1),
    fromSdrId: z.string().min(1).optional(),
    companyIds: z.array(z.string().min(1)).max(5000).optional(),
}).refine((d) => d.fromSdrId || d.companyIds?.length, { message: "Indiquez les entreprises ou le SDR d'origine" });

export const POST = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole(["MANAGER", "BUSINESS_DEVELOPER", "SDR"], request);
    const { id } = await params;
    if (!(await canManage(session, id))) return NextResponse.json({ success: false, error: "Accès refusé" }, { status: 403 });
    const data = await validateRequest(request, transferSchema);
    if (data.companyIds?.length) {
        // Only companies of this mission: a crafted id from another client is ignored, not moved.
        const inMission = await prisma.company.findMany({ where: { id: { in: data.companyIds }, list: { missionId: id } }, select: { id: true } });
        data.companyIds = inMission.map((c) => c.id);
        if (!data.companyIds.length) return NextResponse.json({ success: false, error: "Aucune de ces entreprises n'est dans la mission." }, { status: 400 });
    }
    try {
        const result = await transferCompanies(ownershipDb, { id: session.user.id, role: session.user.role }, { missionId: id, ...data });
        return successResponse(result);
    } catch (err) {
        if (!(err instanceof OwnershipError)) throw err;
        return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }
});
