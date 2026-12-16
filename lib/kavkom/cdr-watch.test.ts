import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWERED_CHECKS_MS, UNANSWERED_CHECKS_MS, watchCdr, type CdrWatchDeps } from "./cdr-watch";

/** A clock that only moves when the watcher sleeps; `landsAt` = when Kavkom has the CDR ready. */
function fake(landsAt: number, opts: { answered?: boolean; syncFails?: boolean } = {}) {
    let now = 0;
    let settled = false;
    const syncs: number[] = [];
    const deps: CdrWatchDeps = {
        sleep: async (ms) => {
            now += ms;
        },
        now: () => now,
        read: async () => ({ settled, answered: opts.answered ?? true }),
        sync: async () => {
            syncs.push(now);
            if (opts.syncFails) throw new Error("kavkom down");
            if (now >= landsAt) settled = true;
        },
    };
    return { deps, syncs };
}

test("a CDR that is late by a few seconds is read within seconds, not at the 8 s mark", async () => {
    const f = fake(3_000);
    await watchCdr(f.deps);
    assert.ok(f.syncs.at(-1)! <= 4_500, `read at ${f.syncs.at(-1)} ms`);
});

test("stops as soon as the call has its CDR", async () => {
    const f = fake(0);
    await watchCdr(f.deps);
    assert.equal(f.syncs.length, 1);
});

test("a call already settled is never synced", async () => {
    const f = fake(0);
    await watchCdr({ ...f.deps, read: async () => ({ settled: true, answered: true }) });
    assert.equal(f.syncs.length, 0);
});

test("a call that no longer exists is not watched", async () => {
    const f = fake(0);
    await watchCdr({ ...f.deps, read: async () => null });
    assert.equal(f.syncs.length, 0);
});

test("gives up after the last check when no CDR ever comes", async () => {
    const f = fake(Infinity);
    await watchCdr(f.deps);
    assert.deepEqual(f.syncs, [...ANSWERED_CHECKS_MS]);
});

test("an unanswered call keeps the slow checks: nothing is waiting on its recording", async () => {
    const f = fake(Infinity, { answered: false });
    await watchCdr(f.deps);
    assert.deepEqual(f.syncs, [...UNANSWERED_CHECKS_MS]);
});

test("one failed read of Kavkom's call log does not end the watch", async () => {
    const f = fake(Infinity, { syncFails: true });
    await watchCdr(f.deps);
    assert.equal(f.syncs.length, ANSWERED_CHECKS_MS.length);
});
