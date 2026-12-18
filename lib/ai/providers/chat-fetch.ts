/**
 * Drop-in for `fetch("https://api.openai.com/v1/chat/completions", init)` in
 * the routes that call OpenAI by hand. Off the tailee pilot it is exactly that
 * fetch. Under AI_GATEWAY=tailee (lib/ai/providers/tailee.ts) the same request
 * goes to tailee's Chat Completions: tailee key in place of the OpenAI one,
 * model renamed "<provider>/<id>", a run id on the call and outcome reports.
 *
 * Runs and outcomes (https://api.tailee.ai/agents/connect.md, part 2):
 *  - a call alone is its own run: an HTTP error or an exception reports
 *    "failure", an HTTP 200 reports nothing (a status code is not a check);
 *  - a caller with retries or fallback models passes a run from
 *    `startChatRun`: every call carries its id and the caller reports once, at
 *    the end — "success" only after its own validation accepted the result.
 *
 * Only Chat Completions: tailee answers 404 on /audio/transcriptions and
 * /responses (checked 2026-12-15), so transcription, web search and PDF OCR
 * stay on OpenAI.
 */

import { integrationKey } from "@/lib/integrations/keys";
import { OPENAI_DEFAULT_BASE_URL } from "./catalog";
import { TAILEE_RUN_HEADER, isTaileeActive, newTaileeRunId, reportTaileeOutcome, taileeBaseUrl, taileeModelId, type TaileeOutcome } from "./tailee";

export const OPENAI_CHAT_COMPLETIONS_URL = `${OPENAI_DEFAULT_BASE_URL}/chat/completions`;

/** One workflow run on tailee's side. Inert (no id, reports dropped) off the pilot. */
export interface ChatRun {
    readonly id: string | null;
    /** Never blocks nor throws (3 s timeout, errors swallowed). The last report wins on tailee's side. */
    report(outcome: TaileeOutcome): void;
}

function activeTaileeKey(): string | undefined {
    return isTaileeActive() ? integrationKey("TAILEE_API_KEY")?.trim() || undefined : undefined;
}

/** A run for `workflow` ("email-draft", "rdv-fiche-audio"...): pass it to every call of that run. */
export function startChatRun(workflow: string): ChatRun {
    const key = activeTaileeKey();
    if (!key) return { id: null, report: () => {} };
    const id = newTaileeRunId(workflow);
    return { id, report: (outcome) => void reportTaileeOutcome(id, outcome, { apiKey: key }) };
}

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
 * `workflow` names the run on tailee's side. With the pilot on but no tailee
 * key, the call stays on OpenAI.
 */
export async function chatCompletionsFetch(workflow: string, init: RequestInit = {}, options: { run?: ChatRun } = {}): Promise<Response> {
    const taileeKey = activeTaileeKey();
    if (!taileeKey) return fetch(OPENAI_CHAT_COMPLETIONS_URL, init);

    // The caller's run: the caller reports. Otherwise this call is the run.
    const own = !options.run?.id;
    const run = own ? startChatRun(workflow) : options.run!;
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${taileeKey}`);
    if (run.id) headers.set(TAILEE_RUN_HEADER, run.id);
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    try {
        const response = await fetch(`${taileeBaseUrl()}/chat/completions`, { ...init, headers, body: taileeBody(init.body) });
        if (own && !response.ok) run.report("failure");
        return response;
    } catch (err) {
        if (own) run.report("failure");
        throw err;
    }
}
