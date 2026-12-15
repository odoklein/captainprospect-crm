/**
 * chatCompletionsFetch: OpenAI off the pilot, tailee on it.
 *     npx tsx --test lib/ai/providers/chat-fetch.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { chatCompletionsFetch, OPENAI_CHAT_COMPLETIONS_URL } from "./chat-fetch";

type Seen = { url: string; headers: Headers; body: unknown };

async function withEnv(env: Record<string, string | undefined>, run: (seen: Seen[]) => Promise<void>): Promise<void> {
    const saved: Record<string, string | undefined> = {};
    for (const k of Object.keys(env)) saved[k] = process.env[k];
    const savedFetch = globalThis.fetch;
    const seen: Seen[] = [];
    for (const [k, v] of Object.entries(env)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
        seen.push({ url: String(url), headers: new Headers(init.headers), body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
        return new Response("{}", { status: 200 });
    }) as typeof fetch;
    try {
        await run(seen);
    } finally {
        globalThis.fetch = savedFetch;
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
}

const init = () => ({
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer sk-openai-test" },
    body: JSON.stringify({ model: "gpt-4.1-mini", messages: [] }),
});

test("off: same request to OpenAI", async () => {
    await withEnv({ AI_GATEWAY: undefined, TAILEE_API_KEY: "TL-test" }, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        assert.equal(seen.length, 1);
        assert.equal(seen[0].url, OPENAI_CHAT_COMPLETIONS_URL);
        assert.equal(seen[0].headers.get("authorization"), "Bearer sk-openai-test");
        assert.equal((seen[0].body as { model: string }).model, "gpt-4.1-mini");
    });
});

test("on: tailee URL, tailee key, provider/model name, run id, then one outcome", async () => {
    await withEnv({ AI_GATEWAY: "tailee", TAILEE_API_KEY: "TL-test", TAILEE_BASE_URL: undefined }, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(seen[0].url, "https://api.tailee.ai/v1/chat/completions");
        assert.equal(seen[0].headers.get("authorization"), "Bearer TL-test");
        assert.match(seen[0].headers.get("x-tailee-run-id") ?? "", /^email-draft-[0-9a-f]{12}$/);
        assert.equal((seen[0].body as { model: string }).model, "openai/gpt-4.1-mini");
        assert.equal(seen[1].url, "https://api.tailee.ai/v1/runs/outcome");
        assert.deepEqual(seen[1].body, { run_id: seen[0].headers.get("x-tailee-run-id"), outcome: "success" });
    });
});

test("on without a tailee key: stays on OpenAI", async () => {
    await withEnv({ AI_GATEWAY: "tailee", TAILEE_API_KEY: undefined }, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        assert.equal(seen[0].url, OPENAI_CHAT_COMPLETIONS_URL);
    });
});
