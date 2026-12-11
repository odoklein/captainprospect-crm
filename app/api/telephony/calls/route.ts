import { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, validateRequest, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { providerFor } from "@/lib/telephony/provider";
import { placeKavkomCall } from "@/lib/kavkom/service";
import { formatDestination } from "@/lib/kavkom/webhook";
import { TELEPHONY_ROLES } from "@/lib/telephony/roles";
import { TelephonyError, createOutboundCall, presentCall } from "@/lib/telephony/service";
import { OwnershipError, claimCompany, ownershipDb } from "@/lib/ownership/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
    to: z.string().trim().min(3).max(40),
    contactId: z.string().min(1).optional().nullable(),
    companyId: z.string().min(1).optional().nullable(),
    campaignId: z.string().min(1).optional().nullable(),
});

// A human dials a few numbers a minute; anything faster is a script.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const g = globalThis as typeof globalThis & { __telephonyDials?: Map<string, number[]> };
const recent: Map<string, number[]> = (g.__telephonyDials ??= new Map());

function allowDial(userId: string): boolean {
    const now = Date.now();
    const hits = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (hits.length >= MAX_PER_WINDOW) {
        recent.set(userId, hits);
        return false;
    }
    hits.push(now);
    recent.set(userId, hits);
    return true;
}

/**
 * POST /api/telephony/calls — registers the call the browser is about to place
 * (Twilio), or places it through Kavkom for a user with a Kavkom extension.
 * The returned id is the only thing the browser sends to Twilio: the TwiML
 * webhook dials the number validated and stored here.
 */
export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole([...TELEPHONY_ROLES], request);
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { kavkomExtension: true, twilioCallerId: true } });
    const provider = user ? providerFor(user) : null;
    if (!provider) return errorResponse("Téléphone intégré non configuré", 503);

    const data = await validateRequest(request, schema);
    if (!allowDial(session.user.id)) return errorResponse("Trop d'appels lancés en une minute", 429);

    // Anti-doublon (lib/ownership): the company is taken and locked for this
    // SDR in the same statement that checks nobody else has it, it is not HS,
    // the contact can still be called and the SDR is still on the mission.
    // A number with no company behind it (a free dial) has nothing to protect.
    if (data.companyId || data.contactId) {
        try {
            await claimCompany(ownershipDb, { id: session.user.id, role: session.user.role }, { companyId: data.companyId, contactId: data.contactId });
        } catch (err) {
            if (!(err instanceof OwnershipError)) throw err;
            if (err.reason !== "unknown_company") return errorResponse(`Appel bloqué. ${err.message}`, err.reason === "not_on_mission" ? 403 : 409);
        }
    }

    try {
        const input = {
            userId: session.user.id,
            to: data.to,
            contactId: data.contactId,
            companyId: data.companyId,
            campaignId: data.campaignId,
        };
        // Kavkom: the server places the call (the SDR's Kavkom app rings first). Twilio: the browser does, with this id.
        const call = provider.kind === "kavkom" ? await placeKavkomCall(provider.config, input) : await createOutboundCall(provider.config, input);
        // In-CRM Kavkom phone: the tab dials this, in the form Kavkom's outbound routes expect.
        const dial = provider.kind === "kavkom" && provider.config.webphone ? formatDestination(call.toNumber, provider.config.dialFormat) : null;
        return successResponse({ ...presentCall(call), ...(dial ? { dial } : {}) }, 201);
    } catch (err) {
        if (err instanceof TelephonyError) return errorResponse(err.message, err.status);
        throw err;
    }
});
