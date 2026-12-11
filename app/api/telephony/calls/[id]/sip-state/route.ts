import { NextRequest, after } from "next/server";
import { z } from "zod";
import { errorResponse, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { syncKavkomCdr } from "@/lib/kavkom/cdr-sync";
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
 * Kavkom (in-CRM phone), says the call was answered, ended or refused. Kavkom's call log is read
 * a little later for the final outcome, duration and recording.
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
                after(async () => {
                    for (const wait of [8_000, 30_000]) {
                        await new Promise((r) => setTimeout(r, wait));
                        await syncKavkomCdr({ minutes: 20 }).catch((e) => console.error("[kavkom] cdr sync after sip end", e));
                    }
                });
            }
            return successResponse(presentCall(call));
        } catch (err) {
            if (err instanceof TelephonyError) return errorResponse(err.message, err.status);
            throw err;
        }
    },
);
