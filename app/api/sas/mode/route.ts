import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { signedGrilleRequired } from "@/lib/grille/enforce";

// ============================================
// GET /api/sas/mode — whether meetings must pass the sas before reaching anyone.
// True on proof instances (signed grille required); agency instances keep the
// manual confirmation and its 24 h auto-confirmation.
// ============================================

export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER", "SDR", "BUSINESS_DEVELOPER"], request);
    return successResponse({ sasRequired: await signedGrilleRequired() });
});
