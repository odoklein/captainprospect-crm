import { NextRequest } from "next/server";
import { syncKavkomCdrSoon } from "@/lib/kavkom/cdr-sync";
import { KAVKOM_PROVIDER } from "@/lib/kavkom/webhook";
import { NotFoundError, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { TELEPHONY_ROLES } from "@/lib/telephony/roles";
import { presentCall } from "@/lib/telephony/service";
import { isFinalStatus } from "@/lib/telephony/status";

export const dynamic = "force-dynamic";

/** GET /api/telephony/calls/[id] — the caller's own call, as Twilio last reported it. */
export const GET = withErrorHandler(
    async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
        const session = await requireRole([...TELEPHONY_ROLES], request);
        const { id } = await params;
        const call = await prisma.telephonyCall.findUnique({ where: { id } });
        if (!call || call.sdrId !== session.user.id) throw new NotFoundError("Appel introuvable");
        // A Kavkom call still waiting for its outcome: read Kavkom's call log (throttled, not awaited).
        if (call.provider === KAVKOM_PROVIDER && (!isFinalStatus(call.status) || !call.childCallSid) && Date.now() - call.startedAt.getTime() < 2 * 3600_000) {
            syncKavkomCdrSoon();
        }
        return successResponse(presentCall(call));
    },
);
