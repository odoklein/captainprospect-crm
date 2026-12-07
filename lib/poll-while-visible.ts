/**
 * setInterval for background refreshes: skips the ticks while the tab is hidden
 * and catches up as soon as it is shown again. Returns the function that stops it.
 */
export function pollWhileVisible(run: () => void, everyMs: number): () => void {
    let last = Date.now();
    const tick = () => {
        if (document.visibilityState !== "visible") return;
        last = Date.now();
        run();
    };
    const onVisible = () => {
        if (document.visibilityState === "visible" && Date.now() - last >= everyMs) tick();
    };
    const timer = window.setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisible);
    };
}
