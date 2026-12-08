import { isFinished, type ListStock } from "@/lib/lists/stock";
import type { HealthStatus } from "@/lib/types/health";
import { cn } from "@/lib/utils";

// One word per list, the same in the library and on the list's own page.
// Only what needs the manager is coloured: « En cours » is the normal state.

export interface ListState {
    label: string;
    dot: string;
    text: string;
    /** Order of « À traiter d'abord ». */
    rank: number;
}

export const LIST_STATES = {
    stalled: { label: "À l'arrêt", dot: "bg-danger", text: "text-danger-ink", rank: 0 },
    risk: { label: "À risque", dot: "bg-warning", text: "text-warning-ink", rank: 1 },
    unreachable: { label: "Sans numéro", dot: "bg-warning", text: "text-warning-ink", rank: 2 },
    fresh: { label: "Pas commencée", dot: "bg-primary-300", text: "text-ink-2", rank: 3 },
    running: { label: "En cours", dot: "bg-primary", text: "text-ink-2", rank: 4 },
    finished: { label: "Terminée", dot: "bg-success", text: "text-ink-2", rank: 5 },
    empty: { label: "Vide", dot: "bg-line-strong", text: "text-ink-3", rank: 6 },
    archived: { label: "Archivée", dot: "bg-line-strong", text: "text-ink-3", rank: 7 },
} satisfies Record<string, ListState>;

/** What is left to call decides first, the pace of the calls next. */
export function listState(list: { isArchived?: boolean }, stock: ListStock, health?: { status: HealthStatus; actions7d: number }): ListState {
    if (list.isArchived) return LIST_STATES.archived;
    if (stock.prospects === 0) return LIST_STATES.empty;
    if (isFinished(stock)) return stock.treated > 0 ? LIST_STATES.finished : LIST_STATES.unreachable;
    if (stock.treated === 0 && !health?.actions7d && health?.status !== "AT_RISK") return LIST_STATES.fresh;
    if (health?.status === "STALLED") return LIST_STATES.stalled;
    if (health?.status === "AT_RISK") return LIST_STATES.risk;
    return LIST_STATES.running;
}

/** Nobody has called for too long, or too slowly, while there is somebody left to call. */
export const needsWatch = (state: ListState) => state === LIST_STATES.stalled || state === LIST_STATES.risk;

export function StateLabel({ state, title, className }: { state: ListState; title?: string; className?: string }) {
    return (
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium", state.text, className)} title={title}>
            <span className={cn("size-1.5 shrink-0 rounded-full", state.dot)} aria-hidden />
            {state.label}
        </span>
    );
}
