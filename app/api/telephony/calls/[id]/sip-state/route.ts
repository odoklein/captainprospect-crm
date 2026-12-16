import { NextRequest, after } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { watchKavkomCdr } from "@/lib/kavkom/cdr-sync";
import { reportKavkomSipState } from "@/lib/kavkom/service";
import { TELEPHONY_ROLES } from "@/lib/telephony/roles";
import { TelephonyError, presentCall } from "@/lib/telephony/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("state", [
    z.object({ state: z.literal("answered") }),
    z.object({ state: z.literal("ended") }),
    z.object({ state: z.literal("rejected"), code: z.number().int().min(300).max(699) }),
]);

/**
 * POST /api/telephony/calls/[id]/sip-state — the SDR's tab, which dialled the prospect through
 * Kavkom (in-CRM phone), says the call was answered, ended or refused. Kavkom's call log is then
 * watched for the final outcome, duration and recording (lib/kavkom/cdr-watch).
 */
export const POST = withErrorHandler(
    async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
        const session = await requireRole([...TELEPHONY_ROLES], request);
        const parsed = schema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return errorResponse("État d'appel invalide", 400);
        const { id } = await params;
        try {
            const call = await reportKavkomSipState(id, session.user.id, parsed.data);
            if (parsed.data.state !== "answered") {
                after(() => watchKavkomCdr(id));
            }
            return successResponse(presentCall(call));
        } catch (err) {
            if (err instanceof TelephonyError) return errorResponse(err.message, err.status);
            throw err;
        }
    },
);
