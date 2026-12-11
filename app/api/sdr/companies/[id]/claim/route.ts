import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { TELEPHONY_ROLES } from "@/lib/telephony/roles";
import { OwnershipError, claimCompany, ownershipDb, ownershipOf, presentOwnership, releaseLock } from "@/lib/ownership/service";

// ============================================
// /api/sdr/companies/[id]/claim — anti-doublon d'appels (lib/ownership).
//   POST    the open pane holds the technical lock (own: true also takes the
//           company); sent again every 30 s to keep it. 409 with the
//           company's state when it is HS, another SDR's, or being worked.
//   DELETE  the pane closes: the lock is freed, the ownership stays.
//   GET     who works the company, read-only.
// Body / query: contactId (optional), the contact on screen.
// ============================================

type Params = { params: Promise<{ id: string }> };

// own: true takes the company now; the pane only locks (taken at the first call or result).
const bodySchema = z.object({ contactId: z.string().min(1).nullish(), own: z.boolean().optional() }).default({});

export const POST = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole([...TELEPHONY_ROLES], request);
    const { id } = await params;
    const body = bodySchema.parse(await request.json().catch(() => ({})));
    const actor = { id: session.user.id, role: session.user.role };
    try {
        const row = await claimCompany(ownershipDb, actor, { companyId: id, contactId: body.contactId ?? null }, { own: body.own === true });
        return successResponse({ ownership: presentOwnership(row, actor.id) });
    } catch (err) {
        if (!(err instanceof OwnershipError)) throw err;
        return NextResponse.json(
            { success: false, error: err.message, reason: err.reason, ownership: err.state ? presentOwnership(err.state, actor.id) : null },
            { status: err.reason === "unknown_company" ? 404 : err.reason === "not_on_mission" ? 403 : 409 },
        );
    }
});

export const DELETE = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole([...TELEPHONY_ROLES], request);
    const { id } = await params;
    await releaseLock(ownershipDb, session.user.id, { companyId: id });
    return successResponse({ released: true });
});

export const GET = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole([...TELEPHONY_ROLES], request);
    const { id } = await params;
    const row = await ownershipOf(ownershipDb, { companyId: id });
    return successResponse({ ownership: presentOwnership(row, session.user.id) });
});
