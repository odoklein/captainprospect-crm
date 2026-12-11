/**
 * tailee gateway (pilot). Off unless the instance sets AI_GATEWAY=tailee: then
 * every OpenAI call of the provider layer, and the meeting-sheet route, go to
 * tailee's OpenAI-compatible API with the TAILEE_API_KEY integration key.
 *
 *   AI_GATEWAY=tailee            the switch (demo instance only)
 *   TAILEE_API_KEY               team key, one per environment (integration store or env)
 *   TAILEE_BASE_URL              defaults to https://api.tailee.ai/v1
 *   TAILEE_MODEL_MAP             JSON {"gpt-4o-mini":"openai/gpt-4o-mini"}; ids listed by GET /v1/models
 *   TAILEE_RESIDENCY             "eu" (default) or "us"
 *
 * Runs: each workflow run carries one X-Tailee-Run-Id ("assistant-<12 hex>")
 * on all its model calls, and ends with one outcome report. The report never
 * blocks nor fails the workflow: 3 s timeout, every error swallowed, no retry.
 */

import { randomBytes } from "node:crypto";

export const TAILEE_DEFAULT_BASE_URL = "https://api.tailee.ai/v1";
export const TAILEE_RUN_HEADER = "X-Tailee-Run-Id";
const OUTCOME_TIMEOUT_MS = 3_000;

type Env = Record<string, string | undefined>;

export function isTaileeActive(env: Env = process.env): boolean {
    return env.AI_GATEWAY?.trim().toLowerCase() === "tailee";
}

export function taileeBaseUrl(env: Env = process.env): string {
    return (env.TAILEE_BASE_URL?.trim() || TAILEE_DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function modelMap(env: Env): Record<string, string> {
    const raw = env.TAILEE_MODEL_MAP?.trim();
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
    } catch {
        return {};
    }
}

/** tailee names models "<provider>/<id>"; the map overrides when its list differs. */
export function taileeModelId(catalogId: string, env: Env = process.env): string {
    const mapped = modelMap(env)[catalogId];
    if (typeof mapped === "string" && mapped.trim()) return mapped.trim();
    return catalogId.includes("/") ? catalogId : `openai/${catalogId}`;
}

const RUN_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

/** "<workflow>-<12 hex>", new for every run. */
export function newTaileeRunId(workflow: string): string {
    const name = workflow.replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 100) || "run";
    return `${name}-${randomBytes(6).toString("hex")}`;
}

export function isValidTaileeRunId(id: string): boolean {
    return RUN_ID_RE.test(id);
}

export type TaileeOutcome = "success" | "failure" | "unknown";

export type OutcomeFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number }>;

/**
 * POST /v1/runs/outcome. Resolves to the HTTP status, or null when the call
 * failed or timed out; never throws.
 */
export async function reportTaileeOutcome(
    runId: string,
    outcome: TaileeOutcome,
    options: { apiKey: string | undefined; env?: Env; fetchImpl?: OutcomeFetch },
): Promise<number | null> {
    if (!options.apiKey || !isValidTaileeRunId(runId)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OUTCOME_TIMEOUT_MS);
    try {
        const doFetch = options.fetchImpl ?? (fetch as unknown as OutcomeFetch);
        const response = await doFetch(`${taileeBaseUrl(options.env)}/runs/outcome`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.apiKey.trim()}` },
            body: JSON.stringify({ run_id: runId, outcome }),
            signal: controller.signal,
        });
        return response.status;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}
