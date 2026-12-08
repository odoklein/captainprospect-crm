import type { KnownCompanies, PlannedCompany } from "@/lib/import/plan";
import type { ListReach } from "@/lib/lists/stock";

/** A CRM answer, or an error whose message can be shown. */
export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
    const { json, ...rest } = init ?? {};
    const res = await fetch(
        url,
        json === undefined ? rest : { method: "POST", ...rest, headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) },
    );
    const body = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null;
    if (!res.ok || !body?.success) throw new Error(body?.error ?? "Le serveur n'a pas répondu. Réessayez dans un instant.");
    return body.data as T;
}

export interface MissionOption {
    id: string;
    name: string;
    status: string;
    client: { id: string; name: string } | null;
    sdrAssignments: { sdr: { id: string; name: string } }[];
}

export interface ListOption {
    id: string;
    name: string;
    isArchived?: boolean;
    missionId: string;
    stats?: { reach?: ListReach };
}

export interface Destination {
    missionId: string;
    /** "" for a new list. */
    listId: string;
    /** Name of the new list. */
    name: string;
    /** Archive the chosen list and start a fresh one under the same name. */
    replace: boolean;
}

const PER_CALL = 5000;

interface KnownAnswer {
    existing: { index: number; listName: string | null; sameList: boolean; worked: boolean }[];
    booked: number[];
}

/** Which companies of the file the CRM already has, asked in parts for big files. */
export async function findKnown(companies: PlannedCompany[], to: Destination, scope: "list" | "mission", signal: AbortSignal): Promise<KnownCompanies> {
    const known: KnownCompanies = { existing: new Map(), booked: new Set() };
    for (let from = 0; from < companies.length; from += PER_CALL) {
        const part = companies.slice(from, from + PER_CALL);
        const answer = await api<KnownAnswer>("/api/lists/import/simulate", {
            signal,
            json: {
                companies: part.map(({ name, website, phone }) => ({ name, website, phone })),
                // A replaced list starts empty: only past meetings still count.
                ...(to.listId && !to.replace ? { listId: to.listId } : { missionId: to.missionId }),
                duplicateScope: to.replace ? "list" : scope,
            },
        });
        for (const { index, ...match } of answer.existing) known.existing.set(part[index].key, match);
        for (const index of answer.booked) known.booked.add(part[index].key);
    }
    return known;
}
