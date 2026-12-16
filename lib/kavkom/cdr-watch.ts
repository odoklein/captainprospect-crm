// ============================================
// KAVKOM — when to look for the CDR of a call that just ended. Pure: the clock, the row
// and the sync are passed in (wired in ./cdr-sync).
//
// The CDR carries the recording, and the AI summary and suggested result start from it.
// Kavkom writes it a moment after the hang-up, at no fixed delay: looking once and then
// again 8 or 30 s later is what made some suggestions take 10 to 40 s.
// ============================================

/** Milliseconds after the hang-up. A conversation: the SDR is waiting for the suggestion. */
export const ANSWERED_CHECKS_MS = [700, 1_500, 2_500, 3_500, 5_000, 7_000, 10_000, 15_000, 22_000, 32_000] as const;
/** Nobody picked up: « Pas de réponse » needs no recording, the CDR only confirms the outcome. */
export const UNANSWERED_CHECKS_MS = [8_000, 38_000] as const;

export interface CdrWatchDeps {
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    /** `settled`: the call has its CDR. Null when the call no longer exists. */
    read: () => Promise<{ settled: boolean; answered: boolean } | null>;
    sync: () => Promise<unknown>;
}

export async function watchCdr(deps: CdrWatchDeps): Promise<void> {
    const start = deps.now();
    const first = await deps.read();
    if (!first || first.settled) return;
    for (const at of first.answered ? ANSWERED_CHECKS_MS : UNANSWERED_CHECKS_MS) {
        const wait = start + at - deps.now();
        if (wait > 0) await deps.sleep(wait);
        const row = await deps.read();
        if (!row || row.settled) return;
        try {
            await deps.sync();
        } catch (err) {
            console.error("[kavkom] cdr watch", err);
        }
    }
}
