// One-off: save the outcome of a softphone call whose result form was lost (tab broken by a
// deploy mid-call), through the app's own recordAction — as the SDR who placed the call, so the
// action, the anti-doublon state and the stats are hers. The AI summary and the transcript are
// copied from the call by linkCallToAction → syncSummaryToAction, as on a normal save.
//
//   DATABASE_URL=… npx tsx scripts/recover-cut-call.ts <telephonyCallId> [--apply]
//
// Without --apply: prints what it would save, writes nothing.

import { prisma } from "@/lib/prisma";
import { recordAction, type CreateActionPayload } from "@/lib/actions/record-action";
import type { CallAiSummary } from "@/lib/telephony/summary-shape";

async function main() {
    const [callId, flag] = process.argv.slice(2);
    if (!callId) throw new Error("usage: recover-cut-call.ts <telephonyCallId> [--apply]");
    const call = await prisma.telephonyCall.findUnique({
        where: { id: callId },
        select: { id: true, sdrId: true, status: true, actionId: true, contactId: true, companyId: true, campaignId: true, durationSec: true, startedAt: true, aiSummaryStatus: true, aiSummary: true, sdr: { select: { name: true, role: true } } },
    });
    if (!call) throw new Error("call not found");
    if (call.actionId) throw new Error(`call already qualified (action ${call.actionId})`);
    if (!call.campaignId) throw new Error("call has no campaign");
    const s = (call.aiSummary ?? null) as (CallAiSummary & { suggestedStatus?: string | null }) | null;
    if (call.aiSummaryStatus !== "done" || !s?.suggestedStatus) throw new Error("no AI summary with a suggested status");

    const when = call.startedAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });
    const payload: CreateActionPayload = {
        companyId: call.companyId ?? undefined,
        contactId: call.contactId ?? undefined,
        campaignId: call.campaignId,
        channel: "CALL",
        callbackDate: undefined,
        result: s.suggestedStatus,
        duration: call.durationSec ?? undefined,
        telephonyCallId: call.id,
        note: `Résultat saisi après coup (fiche perdue pendant une mise à jour du CRM, appel du ${when}), d'après le résumé IA. ${s.nextSteps?.[0] ?? ""}`.trim().slice(0, 500),
        ...(s.suggestedStatus === "ORIENTE_AUTRE_INTERLOCUTEUR" ? { redirect: { toIdentify: true } as const } : {}),
    };
    const company = call.companyId ? await prisma.company.findUnique({ where: { id: call.companyId }, select: { name: true } }) : null;
    console.log(JSON.stringify({ sdr: call.sdr.name, role: call.sdr.role, company: company?.name, status: call.status, payload }, null, 2));
    if (flag !== "--apply") return console.log("dry run: nothing written");

    let result;
    try {
        result = await recordAction({ id: call.sdrId, role: call.sdr.role }, payload);
    } catch (err) {
        // after() has no request scope here; it only schedules the RDV fiche (not an RDV).
        console.log("after-save step skipped:", err instanceof Error ? err.message.slice(0, 120) : err);
    }
    if (result && !result.ok) throw new Error(`refused: ${result.error}`);
    const after = await prisma.telephonyCall.findUnique({ where: { id: callId }, select: { actionId: true } });
    const action = after?.actionId
        ? await prisma.action.findUnique({ where: { id: after.actionId }, select: { id: true, result: true, sdrId: true, duration: true, note: true, callSummary: true, callTranscription: true } })
        : null;
    console.log(JSON.stringify({ linked: !!action, action: action && { ...action, callSummary: action.callSummary?.slice(0, 300), callTranscription: action.callTranscription ? `${action.callTranscription.length} chars` : null } }, null, 2));
}

main()
    .catch((e) => {
        console.error("FAILED:", e instanceof Error ? e.message : e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
