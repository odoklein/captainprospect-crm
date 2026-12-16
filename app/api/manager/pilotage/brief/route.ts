import { NextRequest } from "next/server";
import { errorResponse, requireRole, successResponse, withErrorHandler } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { isVaultConfigured } from "@/lib/call-vault-client";
import { briefEnabled, slackWebhookUrl, startMorningBrief } from "@/lib/manager-pilotage/brief/run";
import { briefGateway } from "@/lib/manager-pilotage/brief/model";
import type { BriefPayload, BriefSections, BriefStats, BriefStatus } from "@/lib/manager-pilotage/brief/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/manager/pilotage/brief?day=YYYY-MM-DD
 * The « Brief du matin » of that morning (else the latest), and the last 30
 * mornings for the day picker.
 */
export const GET = withErrorHandler(async (request: NextRequest) => {
    await requireRole(["MANAGER"], request);
    const day = request.nextUrl.searchParams.get("day");
    const [row, days, enabled] = await Promise.all([
        day && DAY_RE.test(day)
            ? prisma.managerMorningBrief.findUnique({ where: { briefDate: day } })
            : prisma.managerMorningBrief.findFirst({ orderBy: { briefDate: "desc" } }),
        prisma.managerMorningBrief.findMany({ orderBy: { briefDate: "desc" }, take: 30, select: { briefDate: true, readDay: true, status: true } }),
        briefEnabled(),
    ]);
    const payload: BriefPayload = {
        brief: row
            ? {
                  id: row.id,
                  briefDate: row.briefDate,
                  readDay: row.readDay,
                  status: row.status as BriefStatus,
                  trigger: row.trigger,
                  sections: (row.sections as unknown as BriefSections | null) ?? null,
                  stats: (row.stats as unknown as BriefStats | null) ?? null,
                  model: row.model,
                  error: row.error,
                  startedAt: row.startedAt.toISOString(),
                  finishedAt: row.finishedAt?.toISOString() ?? null,
                  slackPostedAt: row.slackPostedAt?.toISOString() ?? null,
              }
            : null,
        days: days.map((d) => ({ briefDate: d.briefDate, readDay: d.readDay, status: d.status as BriefStatus })),
        enabled,
        slackConfigured: !!slackWebhookUrl(),
        vaultConfigured: isVaultConfigured(),
        modelConfigured: !!briefGateway(),
    };
    return successResponse(payload);
});

/** POST /api/manager/pilotage/brief { briefDate? } — (re)write this morning's brief, or that past morning's, now. */
export const POST = withErrorHandler(async (request: NextRequest) => {
    const session = await requireRole(["MANAGER"], request);
    const body = (await request.json().catch(() => null)) as { briefDate?: unknown } | null;
    const briefDate = typeof body?.briefDate === "string" && DAY_RE.test(body.briefDate) ? body.briefDate : null;
    const result = await startMorningBrief({ trigger: "manual", actorId: session.user.id, briefDate });
    if (!result.started) return errorResponse(`Brief non lancé : ${result.reason}.`, 409);
    return successResponse(result);
});
