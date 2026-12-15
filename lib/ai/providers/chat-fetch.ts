/**
 * Drop-in for `fetch("https://api.openai.com/v1/chat/completions", init)` in
 * the routes that call OpenAI by hand. Off the tailee pilot it is exactly that
 * fetch. Under AI_GATEWAY=tailee (lib/ai/providers/tailee.ts) the same request
 * goes to tailee's Chat Completions: tailee key in place of the OpenAI one,
 * model renamed "<provider>/<id>", one run id per call and one outcome report.
 *
 * Only Chat Completions: tailee answers 404 on /audio/transcriptions and
 * /responses (checked 2026-12-15), so transcription, web search and PDF OCR
 * stay on OpenAI.
 */

import { integrationKey } from "@/lib/integrations/keys";
import { OPENAI_DEFAULT_BASE_URL } from "./catalog";
import { TAILEE_RUN_HEADER, isTaileeActive, newTaileeRunId, reportTaileeOutcome, taileeBaseUrl, taileeModelId } from "./tailee";

export const OPENAI_CHAT_COMPLETIONS_URL = `${OPENAI_DEFAULT_BASE_URL}/chat/completions`;

/** Rewrites the JSON body's model for tailee; any other body is passed as is. */
function taileeBody(body: RequestInit["body"]): RequestInit["body"] {
    if (typeof body !== "string") return body;
    try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        if (parsed && typeof parsed.model === "string") parsed.model = taileeModelId(parsed.model);
        return JSON.stringify(parsed);
    } catch {
        return body;
    }
}

/**
 * `workflow` names the run on tailee's side ("email-draft", "comms-summary"...).
 * With the pilot on but no tailee key, the call stays on OpenAI.
 */
export async function chatCompletionsFetch(workflow: string, init: RequestInit = {}): Promise<Response> {
    const taileeKey = isTaileeActive() ? integrationKey("TAILEE_API_KEY")?.trim() : undefined;
    if (!taileeKey) return fetch(OPENAI_CHAT_COMPLETIONS_URL, init);

    const runId = newTaileeRunId(workflow);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${taileeKey}`);
    headers.set(TAILEE_RUN_HEADER, runId);
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    try {
        const response = await fetch(`${taileeBaseUrl()}/chat/completions`, { ...init, headers, body: taileeBody(init.body) });
        void reportTaileeOutcome(runId, response.ok ? "success" : "failure", { apiKey: taileeKey });
        return response;
    } catch (err) {
        void reportTaileeOutcome(runId, "failure", { apiKey: taileeKey });
        throw err;
    }
}
