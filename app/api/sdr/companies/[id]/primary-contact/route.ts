import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { TELEPHONY_ROLES } from "@/lib/telephony/roles";
import { OwnershipError, ownershipDb, presentOwnership, setPrimaryContact } from "@/lib/ownership/service";

// PUT /api/sdr/companies/[id]/primary-contact { contactId } — « Définir principal »
// (anti-doublon §5). The company's owner or a manager; the owner and an HS
// status never change. The new main contact goes first in the owner's queue.

type Params = { params: Promise<{ id: string }> };

const schema = z.object({ contactId: z.string().min(1) });

export const PUT = withErrorHandler(async (request: NextRequest, { params }: Params) => {
    const session = await requireRole([...TELEPHONY_ROLES], request);
    const { id } = await params;
    const { contactId } = await validateRequest(request, schema);
    const contact = await prisma.contact.findFirst({ where: { id: contactId, companyId: id }, select: { id: true } });
    if (!contact) return NextResponse.json({ success: false, error: "Ce contact n'appartient pas à cette entreprise." }, { status: 400 });
    try {
        const row = await setPrimaryContact(ownershipDb, { id: session.user.id, role: session.user.role }, contactId);
        return successResponse({ ownership: presentOwnership(row, session.user.id) });
    } catch (err) {
        if (!(err instanceof OwnershipError)) throw err;
        return NextResponse.json({ success: false, error: err.message, reason: err.reason }, { status: 409 });
    }
});
