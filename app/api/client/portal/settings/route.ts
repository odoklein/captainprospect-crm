import { NextRequest } from "next/server";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { NO_PORTAL_ACCESS } from "@/lib/client-portal/access";
import { getPortalAccess } from "@/lib/client-portal/access.server";

export const GET = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["CLIENT"], request);
    const clientId = session.user.clientId;
    return successResponse(clientId ? await getPortalAccess(clientId) : NO_PORTAL_ACCESS);
});
