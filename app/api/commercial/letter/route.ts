import { NextRequest } from "next/server";
import { errorResponse, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { buildClientLetter } from "@/lib/client-portal/letter.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================
// GET /api/commercial/letter
// The commercial portal home: the same letter as the client admin's
// (GET /api/client/letter), for the commercial's client. The upcoming RDV are
// the commercial's own, and the invoiced amounts are left out.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["COMMERCIAL"], request);
    const interlocuteurId = session.user.interlocuteurId;
    if (!interlocuteurId) return errorResponse("Profil commercial introuvable", 403);
    const interlocuteur = await prisma.clientInterlocuteur.findUnique({ where: { id: interlocuteurId }, select: { clientId: true } });
    if (!interlocuteur) return errorResponse("Profil commercial introuvable", 403);
    return successResponse(await buildClientLetter(interlocuteur.clientId, new Date(), { interlocuteurId }));
});
