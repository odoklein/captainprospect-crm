// The brief's model calls: plain Chat Completions in JSON mode, no tools.
//
// Tailee whenever TAILEE_API_KEY is set — for this brief only, even when the
// global AI_GATEWAY switch is off (decided 2026-12-16) — else OpenAI direct.
// All calls of one brief share one tailee run id; the caller reports one
// outcome at the end (reportOutcome).

import { integrationKey } from "@/lib/integrations/keys";
import { OPENAI_DEFAULT_BASE_URL } from "@/lib/ai/providers/catalog";
import { TAILEE_RUN_HEADER, newTaileeRunId, reportTaileeOutcome, taileeBaseUrl, taileeModelId } from "@/lib/ai/providers/tailee";
import { recordAiUsage } from "@/lib/ai/ledger";
import { calculateTokenCost } from "@/lib/ai/usage";

const CALL_TIMEOUT_MS = 240_000;
const RETRIES = 2;

export interface Gateway {
    kind: "tailee" | "openai";
    url: string;
    key: string;
    runId: string | null;
}

export function briefGateway(): Gateway | null {
    const tailee = integrationKey("TAILEE_API_KEY")?.trim();
    if (tailee) return { kind: "tailee", url: `${taileeBaseUrl()}/chat/completions`, key: tailee, runId: newTaileeRunId("pilotage-brief") };
    const openai = integrationKey("OPENAI_API_KEY")?.trim();
    if (openai) return { kind: "openai", url: `${OPENAI_DEFAULT_BASE_URL}/chat/completions`, key: openai, runId: null };
    return null;
}

/** tailee names models « provider/id »; taileeModelId assumes OpenAI for a bare id. */
export function taileeModel(model: string): string {
    if (!model.includes("/") && /^deepseek-/i.test(model)) return `deepseek/${model}`;
    return taileeModelId(model);
}

export interface ModelUsage {
    calls: number;
    /** Calls that tailee failed and OpenAI answered. */
    fallbacks: number;
    inputTokens: number;
    outputTokens: number;
    costEur: number;
}

export const emptyModelUsage = (): ModelUsage => ({ calls: 0, fallbacks: 0, inputTokens: 0, outputTokens: 0, costEur: 0 });

export class BriefModelError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One JSON answer. Retries twice on 429 / 5xx / network errors, then throws. */
export async function briefChatJson(
    gw: Gateway,
    input: { model: string; system: string; user: string; tier: "standard" | "deep" },
    usage: ModelUsage,
): Promise<unknown> {
    const headers: Record<string, string> = { Authorization: `Bearer ${gw.key}`, "Content-Type": "application/json" };
    if (gw.runId) headers[TAILEE_RUN_HEADER] = gw.runId;
    const body = JSON.stringify({
        model: gw.kind === "tailee" ? taileeModel(input.model) : input.model,
        messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
        ],
        response_format: { type: "json_object" },
    });

    let lastError = "";
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
        if (attempt) await sleep(2_000 * attempt);
        const started = Date.now();
        let res: Response;
        try {
            res = await fetch(gw.url, { method: "POST", headers, body, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
        } catch (e) {
            lastError = e instanceof Error ? e.message : String(e);
            continue;
        }
        if (res.status === 429 || res.status >= 500) {
            const detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
            lastError = `${gw.kind} ${res.status}${detail ? ` ${detail}` : ""}`;
            continue;
        }
        const json = (await res.json().catch(() => null)) as {
            choices?: { message?: { content?: string } }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
            error?: { message?: string };
        } | null;
        if (!res.ok) throw new BriefModelError(`${gw.kind} ${res.status}: ${json?.error?.message ?? "erreur"}`.slice(0, 300));

        const inputTokens = json?.usage?.prompt_tokens ?? 0;
        const outputTokens = json?.usage?.completion_tokens ?? 0;
        const cached = json?.usage?.prompt_tokens_details?.cached_tokens ?? 0;
        usage.calls += 1;
        usage.inputTokens += inputTokens;
        usage.outputTokens += outputTokens;
        usage.costEur += calculateTokenCost({ inputTokens, cachedInputTokens: cached, outputTokens }, input.model).costEur;
        recordAiUsage({
            surface: "pilotage.brief",
            model: input.model,
            usage: { inputTokens, cachedInputTokens: cached, outputTokens, reasoningTokens: 0, totalTokens: inputTokens + outputTokens },
            latencyMs: Date.now() - started,
            tier: input.tier,
            dataClass: "raw_crm",
            runId: gw.runId,
        });

        const content = json?.choices?.[0]?.message?.content ?? "";
        try {
            return JSON.parse(content);
        } catch {
            // Some models wrap the JSON in prose: take the outermost object.
            const a = content.indexOf("{");
            const b = content.lastIndexOf("}");
            if (a >= 0 && b > a) {
                try {
                    return JSON.parse(content.slice(a, b + 1));
                } catch {
                    /* fall through */
                }
            }
            lastError = "réponse non JSON";
        }
    }
    throw new BriefModelError(`Le modèle n’a pas répondu (${lastError}).`);
}

/**
 * Tailee first; when it keeps failing on a call (5xx / 429 / network after the retries) and an
 * OpenAI key exists, that one call goes to OpenAI direct, so a gateway incident does not cost
 * the morning's brief. `usage.fallbacks` counts them.
 */
export async function briefChatJsonWithFallback(
    gw: Gateway,
    input: { model: string; system: string; user: string; tier: "standard" | "deep" },
    usage: ModelUsage,
): Promise<unknown> {
    try {
        return await briefChatJson(gw, input, usage);
    } catch (error) {
        const openai = gw.kind === "tailee" ? integrationKey("OPENAI_API_KEY")?.trim() : undefined;
        if (!openai || !(error instanceof BriefModelError) || !/n’a pas répondu/.test(error.message)) throw error;
        console.warn("[pilotage.brief] tailee failed, falling back to OpenAI:", error.message);
        usage.fallbacks += 1;
        return briefChatJson({ kind: "openai", url: `${OPENAI_DEFAULT_BASE_URL}/chat/completions`, key: openai, runId: null }, input, usage);
    }
}

export function reportOutcome(gw: Gateway, ok: boolean): void {
    if (gw.kind !== "tailee" || !gw.runId) return;
    void reportTaileeOutcome(gw.runId, ok ? "success" : "failure", { apiKey: gw.key });
}
