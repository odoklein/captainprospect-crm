/** Runs `task` once the browser has nothing better to do (at most `timeoutMs` later). Returns a cancel function. */
export function whenIdle(task: () => void, timeoutMs = 4000): () => void {
    if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(task, { timeout: timeoutMs });
        return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(task, 1500); // Safari
    return () => globalThis.clearTimeout(id);
}
