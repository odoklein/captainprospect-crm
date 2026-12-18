// Runs the tailee-tracked agents N times through their real code, for tailee's optimisation work.
//   npx tsx scripts/tailee-runs.ts [assistant=5] [brief=18] [companion=20] [fiche=15]
// Needs AI_GATEWAY=tailee and TAILEE_API_KEY (env or Paramètres → Intégrations), against DATABASE_URL.
//
// Saves nothing, except the brief: it writes past mornings that have no brief yet, never one that exists.
//   assistant  runAgentTurn on the synthetic eval world (lib/ai/agent/evals): no database, no CRM data; turn limit 10 min
//   brief      startMorningBrief on past working days with no row, newest first, until N are written (DONE)
//   companion  the improved-script call on active campaigns with call notes; the campaign is not updated
//   fiche      the « fiche RDV » call on recent call transcriptions; nothing is saved
// Cheap models for the test, over the instance's own settings. The brief, script-companion and fiche
// already default to these in the app; the assistant does not (gpt-5.5).
// TAILEE_RUNS_MODELS=app keeps the app's models. All are read per call, after this runs.
if (process.env.TAILEE_RUNS_MODELS !== "app") {
    process.env.OPENAI_ASSISTANT_MODEL = "gpt-4.1-mini";
    process.env.OPENAI_ASSISTANT_FALLBACK_MODEL = "gpt-4o-mini";
    process.env.PILOTAGE_BRIEF_MODEL = "gpt-4.1-mini";
    process.env.PILOTAGE_BRIEF_DEEP_MODEL = "gpt-4.1-mini"; // the brief's final step, gpt-5.2 in the app
    process.env.SCRIPT_COMPANION_MODEL = "gpt-4o-mini";
    process.env.OPENAI_MODEL = "gpt-4o-mini"; // rdv-fiche-audio
}
process.env.ASSISTANT_TURN_DEADLINE_MS = "600000";
process.env.ASSISTANT_DEEP_TURN_DEADLINE_MS = "600000";

import { prisma } from "@/lib/prisma";
import { startIntegrationKeys } from "@/lib/integrations/store";
import { integrationKey } from "@/lib/integrations/keys";
import { isTaileeActive } from "@/lib/ai/providers/tailee";
import { runAgentTurn, providerChat } from "@/lib/ai/agent/runtime";
import { getAssistantModelConfig, planTurn } from "@/lib/ai/agent/models";
import { buildToolUsagePrompt, buildReasoningPrompt } from "@/lib/ai/tools/loop";
import { getAssistantSystemPrompt } from "@/lib/assistant/projet/systemPrompt";
import { installFixtureTools, fixtureContext } from "@/lib/ai/agent/evals/fixtures";
import { SCENARIOS } from "@/lib/ai/agent/evals/scenarios";
import { startMorningBrief } from "@/lib/manager-pilotage/brief/run";
import { buildImprovedAiScript, loadImprovedScriptInput } from "@/lib/campaigns/script-companion-ai";
import { generateFicheFromTranscription } from "@/lib/ai/mistral-fiche";

function count(name: string, fallback: number): number {
    const hit = process.argv.slice(2).find((a) => a.startsWith(`${name}=`));
    const n = hit ? Number(hit.split("=")[1]) : fallback;
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

const log = (agent: string, i: number, data: Record<string, unknown>) => console.log(JSON.stringify({ agent, i, ...data }));

/** Varied asks: figures, follow-up, several tools, a calculation, an action to confirm, an empty result, a failing tool. */
const ASSISTANT_ORDER = ["lookup_rdv_30d", "follow_up_top_sdr", "multi_tool_status", "calc_rdv_per_action", "confirm_send_draft", "empty_upcoming_meetings", "failed_tool_lists", "period_this_month"];

async function assistantRuns(n: number) {
    const config = getAssistantModelConfig();
    const plan = planTurn(config, "standard");
    const picked = ASSISTANT_ORDER.map((id) => SCENARIOS.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s);
    let world = picked[0]?.world ?? "normal";
    const recorder = installFixtureTools(() => world);
    try {
        for (let i = 0; i < n; i++) {
            const scenario = picked[i % picked.length];
            world = scenario.world;
            recorder.reset();
            const ctx = fixtureContext(scenario.project === "none" ? { project: null } : {});
            const systemPrompt = [getAssistantSystemPrompt(ctx), buildToolUsagePrompt(ctx, "standard"), buildReasoningPrompt("standard")].join("\n\n");
            const r = await runAgentTurn(
                { systemPrompt, history: [...(scenario.history ?? []), { role: "user", content: scenario.prompt }], ctx, config, plan },
                { chat: providerChat(), store: null },
            );
            log("assistant", i + 1, {
                scenario: scenario.id, status: r.status, seconds: Math.round(r.latencyMs / 1000), model: r.model, calls: r.usage.calls,
                tools: r.toolCalls, costEur: r.usage.costEur, unverified: r.verification.failed, error: r.error?.code ?? null,
                deadlineSec: plan.deadlineMs / 1000,
            });
        }
    } finally {
        recorder.restore();
    }
}

async function briefRuns(n: number) {
    const existing = new Set((await prisma.managerMorningBrief.findMany({ select: { briefDate: true } })).map((r) => r.briefDate));
    let written = 0;
    for (let back = 1; back <= 60 && written < n; back++) {
        const day = new Date(Date.now() - back * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
        if (existing.has(day)) continue;
        const started = Date.now();
        const res = await startMorningBrief({ trigger: "manual", briefDate: day, wait: true });
        if (!res.started) continue; // weekend, holiday, invalid
        const row = await prisma.managerMorningBrief.findUnique({ where: { briefDate: day }, select: { status: true, readDay: true, error: true } });
        if (row?.status === "DONE") written += 1;
        log("pilotage-brief", written, { briefDate: day, readDay: row?.readDay, status: row?.status, error: row?.error ?? null, seconds: Math.round((Date.now() - started) / 1000) });
    }
}

async function companionRuns(n: number) {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const busy = await prisma.action.groupBy({ by: ["campaignId"], where: { createdAt: { gte: since }, note: { not: null } }, _count: { _all: true } });
    const ids = busy.filter((b) => b.campaignId).sort((a, b) => b._count._all - a._count._all).map((b) => b.campaignId as string);
    if (ids.length === 0) return log("script-companion", 0, { skipped: "no campaign with call notes in the last 7 days" });
    for (let i = 0; i < n; i++) {
        const input = await loadImprovedScriptInput(ids[i % ids.length]);
        if (!input) continue;
        const started = Date.now();
        const script = await buildImprovedAiScript(input);
        log("script-companion", i + 1, { campaignId: input.campaignId, notes: input.notes.length, ok: !!script, chars: script?.length ?? 0, seconds: Math.round((Date.now() - started) / 1000) });
    }
}

async function ficheRuns(n: number) {
    const rows = await prisma.action.findMany({
        where: { callTranscription: { not: null } },
        select: { id: true, callTranscription: true },
        orderBy: { createdAt: "desc" },
        take: 200,
    });
    const usable = rows.filter((r) => (r.callTranscription?.length ?? 0) >= 600).slice(0, n);
    if (usable.length < n) log("rdv-fiche-audio", 0, { note: `only ${usable.length} transcriptions of 600+ characters` });
    for (let i = 0; i < usable.length; i++) {
        const started = Date.now();
        const res = await generateFicheFromTranscription(usable[i].callTranscription!);
        log("rdv-fiche-audio", i + 1, { actionId: usable[i].id, ok: res.ok, chars: usable[i].callTranscription!.length, seconds: Math.round((Date.now() - started) / 1000), ...(res.ok ? {} : { message: res.message }) });
    }
}

async function main() {
    await startIntegrationKeys();
    if (!isTaileeActive() || !integrationKey("TAILEE_API_KEY")) throw new Error("AI_GATEWAY=tailee and TAILEE_API_KEY are both needed");
    const jobs: Array<[string, () => Promise<unknown>]> = [
        ["assistant", () => assistantRuns(count("assistant", 5))],
        ["pilotage-brief", () => briefRuns(count("brief", 18))],
        ["script-companion", () => companionRuns(count("companion", 20))],
        ["rdv-fiche-audio", () => ficheRuns(count("fiche", 15))],
    ];
    const results = await Promise.allSettled(jobs.map(([, run]) => run()));
    results.forEach((r, i) => { if (r.status === "rejected") console.error(`FAILED ${jobs[i][0]}:`, r.reason instanceof Error ? r.reason.message : r.reason); });
}

main().catch((e) => { console.error("FAILED:", e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
