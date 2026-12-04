// What the prospect pane loads for one prospect (company, contact, history),
// shared by the pane and by the queue so the queue can load a prospect before
// it is opened: the next rows while the SDR is on the current one, and a row as
// soon as the pointer rests on it. The pane then opens on data already cached.

import type { QueryClient } from "@tanstack/react-query";
import { sdrUnifiedDrawerActionsKey, sdrUnifiedDrawerCompanyKey, sdrUnifiedDrawerContactKey } from "@/lib/query-keys";

export const ACTIONS_HISTORY_LIMIT = 50;
/** How long a preloaded prospect counts as fresh (the pane's own staleTime). */
const FRESH_MS = 30_000;

async function readData<T>(url: string, error: string, check: (data: unknown) => boolean = Boolean): Promise<T> {
    const r = await fetch(url);
    const j = await r.json();
    if (!j.success || !check(j.data)) throw new Error(j.error || error);
    return j.data as T;
}

export function fetchPaneCompany<T>(companyId: string): Promise<T> {
    return readData<T>(`/api/companies/${companyId}?light=true`, "Impossible de charger la société");
}

export function fetchPaneContact<T>(contactId: string): Promise<T> {
    return readData<T>(`/api/contacts/${contactId}`, "Impossible de charger le contact");
}

/** Whole-company history (copies in the mission's other lists included) when there is a company. */
export function fetchPaneActions<T>(contactId: string | null, companyId: string | null): Promise<T[]> {
    const q = companyId ? `companyId=${companyId}&includeTwins=true` : `contactId=${contactId}`;
    return readData<T[]>(`/api/actions?${q}&limit=${ACTIONS_HISTORY_LIMIT}`, "Impossible de charger l'historique des actions", Array.isArray);
}

/** Loads a prospect into the pane's cache; does nothing for what is already fresh. Never throws. */
export function prefetchProspect(queryClient: QueryClient, p: { contactId: string | null; companyId: string }) {
    const { contactId, companyId } = p;
    void queryClient.prefetchQuery({
        queryKey: sdrUnifiedDrawerCompanyKey(companyId),
        queryFn: () => fetchPaneCompany(companyId),
        staleTime: FRESH_MS,
    });
    if (contactId) {
        void queryClient.prefetchQuery({
            queryKey: sdrUnifiedDrawerContactKey(contactId),
            queryFn: () => fetchPaneContact(contactId),
            staleTime: FRESH_MS,
        });
    }
    void queryClient.prefetchQuery({
        queryKey: sdrUnifiedDrawerActionsKey(contactId, companyId),
        queryFn: () => fetchPaneActions(contactId, companyId),
        staleTime: FRESH_MS,
    });
}
