// Hand-off between the global search and the Appeler cockpit: a prospect picked
// in the search opens in the cockpit's pane, whether or not it is in the queue.
// On /sdr/action the page hears the event at once; from any other page the hit
// waits in sessionStorage until the cockpit mounts.

import type { ProspectHit } from "@/lib/search/prospects";

const KEY = "sdr-open-prospect";
export const OPEN_PROSPECT_EVENT = "sdr:open-prospect";

export function requestOpenProspect(hit: ProspectHit): void {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(hit));
    } catch {
        // Private mode: the event below still reaches an open cockpit.
    }
    window.dispatchEvent(new CustomEvent<ProspectHit>(OPEN_PROSPECT_EVENT, { detail: hit }));
}

/** The prospect waiting to be opened, removed as it is read. */
export function takePendingProspect(): ProspectHit | null {
    try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        sessionStorage.removeItem(KEY);
        return JSON.parse(raw) as ProspectHit;
    } catch {
        return null;
    }
}
