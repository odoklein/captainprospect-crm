import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { aiFailure, findContacts, type ContactsFound } from "@/lib/sourcing/ai.server";
import { leadSchema } from "@/lib/sourcing/schemas";

// ============================================
// POST /api/prospects/sourcing/contacts — the contact waterfall for up to 4
// companies. The registry (dirigeants) and Apollo already came with the
// search; this adds the people read on the company's site and public pages,
// then looks up a standard when the company has none.
// ============================================

export const maxDuration = 300;

const bodySchema = z.object({
    leads: z.array(leadSchema).min(1).max(4),
    role: z.string().trim().max(120).optional(),
});

export const POST = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const { leads, role } = await validateRequest(request, bodySchema);
    const out: Record<string, ContactsFound & { error?: string }> = {};
    for (const lead of leads) {
        try {
            out[lead.id] = await findContacts(lead, role);
        } catch (e) {
            const f = aiFailure(e);
            if (f.status === 402 || f.status === 503) return errorResponse(f.message, f.status);
            out[lead.id] = { contacts: [], note: f.message, error: f.message };
        }
    }
    return successResponse(out);
});
