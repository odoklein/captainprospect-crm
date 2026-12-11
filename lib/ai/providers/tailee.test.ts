/**
 * tailee pilot gateway: routing, model names, run ids, outcome report.
 *     npx tsx --test lib/ai/providers/tailee.test.ts
 * Nothing touches the network: the outcome route is a fake fetch.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { endpointFor, endpointModelId, resolveModel, wireFor } from "./catalog";
import { OPENAI_CHAT_QUIRKS, createChatCompletionsProvider } from "./openai-chat";
import { isValidTaileeRunId, newTaileeRunId, reportTaileeOutcome, taileeModelId, type OutcomeFetch } from "./tailee";

const ON = { AI_GATEWAY: "tailee" };

test("off by default: OpenAI endpoint, catalog model names", () => {
    const e = endpointFor("openai", {});
    assert.equal(e.label, "OpenAI");
    assert.equal(e.keyName, "OPENAI_API_KEY");
    assert.equal(endpointModelId(resolveModel("gpt-4o-mini"), {}), "gpt-4o-mini");
});

test("on: tailee endpoint and key, chat wire, provider/model names, map override", () => {
    const e = endpointFor("openai", ON);
    assert.equal(e.baseUrl, "https://api.tailee.ai/v1");
    assert.equal(e.keyName, "TAILEE_API_KEY");
    assert.equal(e.residency, "eu");
    assert.equal(wireFor(resolveModel("gpt-5.5"), { ...ON, ASSISTANT_WIRE: "responses" }), "openai-chat");
    assert.equal(endpointModelId(resolveModel("gpt-4o-mini"), ON), "openai/gpt-4o-mini");
    assert.equal(taileeModelId("gpt-5.5", { TAILEE_MODEL_MAP: '{"gpt-5.5":"openai/gpt-5.4"}' }), "openai/gpt-5.4");
    assert.equal(taileeModelId("gpt-4.1", { TAILEE_MODEL_MAP: "not json" }), "openai/gpt-4.1");
    assert.equal(endpointFor("openai", { ...ON, TAILEE_BASE_URL: "https://x.test/v1/" }).baseUrl, "https://x.test/v1");
});

test("run ids: workflow-12hex, valid characters, new each time", () => {
    const a = newTaileeRunId("rdv-fiche");
    const b = newTaileeRunId("rdv-fiche");
    assert.match(a, /^rdv-fiche-[0-9a-f]{12}$/);
    assert.notEqual(a, b);
    assert.ok(isValidTaileeRunId(a));
    assert.ok(!isValidTaileeRunId("bad id with spaces"));
});

test("chat calls carry the run id header", async () => {
    const seen: Array<Record<string, string>> = [];
    const saved = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: { headers: Record<string, string> }) => {
        seen.push(init.headers);
        const sse = 'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch;
    try {
        const p = createChatCompletionsProvider({ id: "openai", apiKey: "test-key", baseUrl: "https://api.tailee.ai/v1", quirks: OPENAI_CHAT_QUIRKS, env: ON });
        const base = { model: "gpt-4o-mini", messages: [{ role: "user" as const, content: "hi" }], maxOutputTokens: 10, reasoningEffort: "none" as const, timeoutMs: 2000 };
        await p.call({ ...base, runId: "assistant-0123456789ab" });
        await p.call({ ...base, runId: "assistant-0123456789ab" });
        await p.call(base);
        assert.equal(seen[0]["X-Tailee-Run-Id"], "assistant-0123456789ab");
        assert.equal(seen[1]["X-Tailee-Run-Id"], "assistant-0123456789ab");
        assert.equal(seen[2]["X-Tailee-Run-Id"], undefined);
    } finally {
        globalThis.fetch = saved;
    }
});

test("outcome: posts run_id and outcome, returns the status", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl: OutcomeFetch = async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return { status: 204 };
    };
    const status = await reportTaileeOutcome("rdv-fiche-0123456789ab", "success", { apiKey: "k", env: {}, fetchImpl });
    assert.equal(status, 204);
    assert.equal(calls[0].url, "https://api.tailee.ai/v1/runs/outcome");
    assert.deepEqual(calls[0].body, { run_id: "rdv-fiche-0123456789ab", outcome: "success" });
});

test("outcome: an unresponsive route gives up after 3 s without throwing", async () => {
    const fetchImpl: OutcomeFetch = (_url, init) =>
        new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    const started = Date.now();
    const status = await reportTaileeOutcome("assistant-0123456789ab", "failure", { apiKey: "k", env: {}, fetchImpl });
    assert.equal(status, null);
    assert.ok(Date.now() - started < 4_000);
});

test("outcome: a throwing fetch or a missing key never throws", async () => {
    const boom: OutcomeFetch = async () => {
        throw new Error("network down");
    };
    assert.equal(await reportTaileeOutcome("assistant-0123456789ab", "failure", { apiKey: "k", env: {}, fetchImpl: boom }), null);
    assert.equal(await reportTaileeOutcome("assistant-0123456789ab", "failure", { apiKey: undefined, env: {}, fetchImpl: boom }), null);
});
