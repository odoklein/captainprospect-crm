// Browser side of the grille API (app/api/missions/[id]/grille/**, app/api/missions/grilles).
// Types only from the server modules: nothing server-side reaches the bundle.

import type { GrilleState, GrilleView } from "@/lib/grille/service";
import type { CriterionKind, GrilleTarget } from "@/lib/grille/rules";

export type { GrilleState, GrilleView };

export type GrilleStatePayload = GrilleState & { signedRequired: boolean };

export type GrilleDraftBody = {
    target: GrilleTarget;
    criteria: Array<{ kind: CriterionKind; label: string; guidance: string | null }>;
    changeNote: string | null;
};

export type GrilleMove = "propose" | "withdraw" | "accept" | "request-changes";

export type ClientGrilleMission = {
    id: string;
    name: string;
    status: string;
    inLaunch: boolean;
    proposed: { version: number; proposedAt: string | null } | null;
    current: { version: number; acceptedAt: string | null; acceptedByName: string | null } | null;
};

export const grilleKey = (missionId: string | null) => ["grille", missionId] as const;
export const CLIENT_GRILLES_PREFIX = ["client", "grilles"] as const;
export const clientGrillesKey = (userId: string | undefined) => [...CLIENT_GRILLES_PREFIX, userId] as const;

async function read<T>(res: Response, fallback: string): Promise<T> {
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error || fallback);
    return json.data as T;
}

export async function fetchGrille(missionId: string, signal?: AbortSignal): Promise<GrilleStatePayload> {
    const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/grille`, { signal, cache: "no-store" });
    return read<GrilleStatePayload>(res, "La grille n'a pas pu être chargée.");
}

export async function saveGrilleDraft(missionId: string, body: GrilleDraftBody | { criteria: []; changeNote?: string | null }): Promise<GrilleView> {
    const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/grille`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    return read<GrilleView>(res, "Le brouillon n'a pas été enregistré.");
}

export async function moveGrille(missionId: string, move: GrilleMove, comment?: string): Promise<GrilleView> {
    const res = await fetch(`/api/missions/${encodeURIComponent(missionId)}/grille/${move}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(comment ? { comment } : {}),
    });
    return read<GrilleView>(res, "L'action n'a pas abouti.");
}

export async function fetchClientGrilles(signal?: AbortSignal): Promise<ClientGrilleMission[]> {
    const res = await fetch("/api/missions/grilles", { signal, cache: "no-store" });
    return read<ClientGrilleMission[]>(res, "Vos grilles n'ont pas pu être chargées.");
}
