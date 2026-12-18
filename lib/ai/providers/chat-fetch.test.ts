/**
 * chatCompletionsFetch: OpenAI off the pilot, tailee on it; runs and outcomes
 * as https://api.tailee.ai/agents/connect.md (part 2) asks.
 *     npx tsx --test lib/ai/providers/chat-fetch.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { chatCompletionsFetch, startChatRun, OPENAI_CHAT_COMPLETIONS_URL } from "./chat-fetch";

type Seen = { url: string; headers: Headers; body: unknown };
type Mock = { chatStatus?: number; chatThrows?: boolean; outcomeHangs?: boolean };

async function withEnv(env: Record<string, string | undefined>, run: (seen: Seen[]) => Promise<void>, mock: Mock = {}): Promise<void> {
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
        if (String(url).endsWith("/runs/outcome")) {
            if (mock.outcomeHangs) {
                // Never answers; only the caller's abort ends it.
                return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
            }
            return new Response(null, { status: 204 });
        }
        if (mock.chatThrows) throw new Error("network down");
        return new Response("{}", { status: mock.chatStatus ?? 200 });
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

const ON = { AI_GATEWAY: "tailee", TAILEE_API_KEY: "TL-test", TAILEE_BASE_URL: undefined };
const tick = () => new Promise((r) => setTimeout(r, 10));
const outcomes = (seen: Seen[]) => seen.filter((s) => s.url.endsWith("/runs/outcome"));
const chats = (seen: Seen[]) => seen.filter((s) => s.url.endsWith("/chat/completions"));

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

test("on: tailee URL, tailee key only, provider/model name, run id; a 200 alone reports nothing", async () => {
    await withEnv(ON, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        await tick();
        assert.equal(seen[0].url, "https://api.tailee.ai/v1/chat/completions");
        assert.equal(seen[0].headers.get("authorization"), "Bearer TL-test");
        assert.match(seen[0].headers.get("x-tailee-run-id") ?? "", /^email-draft-[0-9a-f]{12}$/);
        assert.equal((seen[0].body as { model: string }).model, "openai/gpt-4.1-mini");
        assert.equal(outcomes(seen).length, 0);
    });
});

test("on: an HTTP error or an exception reports failure with the call's run id", async () => {
    await withEnv(ON, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        await tick();
        const id = chats(seen)[0].headers.get("x-tailee-run-id");
        assert.deepEqual(outcomes(seen)[0]?.body, { run_id: id, outcome: "failure" });
    }, { chatStatus: 500 });
    await withEnv(ON, async (seen) => {
        await assert.rejects(chatCompletionsFetch("email-draft", init()), /network down/);
        await tick();
        assert.equal((outcomes(seen)[0]?.body as { outcome: string }).outcome, "failure");
    }, { chatThrows: true });
});

test("on: one run — every call carries the same valid id, the caller's outcome carries it too", async () => {
    await withEnv(ON, async (seen) => {
        const run = startChatRun("rdv-fiche-audio");
        await chatCompletionsFetch("rdv-fiche-audio", init(), { run });
        await chatCompletionsFetch("rdv-fiche-audio", init(), { run });
        await tick();
        // The caller owns the run: a call reports nothing by itself.
        assert.equal(outcomes(seen).length, 0);
        run.report("success");
        await tick();
        const ids = chats(seen).map((c) => c.headers.get("x-tailee-run-id"));
        assert.equal(ids.length, 2);
        assert.match(ids[0] ?? "", /^rdv-fiche-audio-[0-9a-f]{12}$/);
        assert.equal(ids[1], ids[0]);
        assert.deepEqual(outcomes(seen)[0]?.body, { run_id: ids[0], outcome: "success" });
    });
});

test("on: an outcome route that never answers does not fail nor hold the workflow", async () => {
    await withEnv(ON, async (seen) => {
        const run = startChatRun("rdv-fiche-audio");
        const response = await chatCompletionsFetch("rdv-fiche-audio", init(), { run });
        const started = Date.now();
        run.report("success"); // fire and forget
        assert.equal(response.status, 200);
        assert.ok(Date.now() - started < 100, "report must not block");
        await new Promise((r) => setTimeout(r, 3_200)); // past the 3 s timeout: no unhandled rejection
        assert.equal(outcomes(seen).length, 1);
    }, { outcomeHangs: true });
});

test("off: a run is inert — no id, reports dropped", async () => {
    await withEnv({ AI_GATEWAY: undefined, TAILEE_API_KEY: "TL-test" }, async (seen) => {
        const run = startChatRun("rdv-fiche-audio");
        assert.equal(run.id, null);
        run.report("success");
        await tick();
        assert.equal(seen.length, 0);
    });
});

test("on without a tailee key: stays on OpenAI", async () => {
    await withEnv({ AI_GATEWAY: "tailee", TAILEE_API_KEY: undefined }, async (seen) => {
        await chatCompletionsFetch("email-draft", init());
        assert.equal(seen[0].url, OPENAI_CHAT_COMPLETIONS_URL);
    });
});
