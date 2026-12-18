"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { ClientMeeting } from "./meetings";

/**
 * The client admin reads every RDV of the client; a commercial reads the RDV
 * assigned to them (GET /api/commercial/meetings). Same list, same screens.
 */
const meetingsQuery = (owner: string) => ({
    queryKey: ["client", "meetings", owner],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ClientMeeting[]> => {
        const url = owner.startsWith("commercial:") ? "/api/commercial/meetings" : `/api/clients/${owner}/meetings`;
        const res = await fetch(url, { signal });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error ?? "Rendez-vous indisponibles");
        return json.data?.allMeetings ?? [];
    },
    // Kept half an hour: coming back shows the list at once and refreshes it behind.
    staleTime: 30_000,
    gcTime: 30 * 60_000,
});

/** Whose list: the client id, or « commercial:<user id> » for a commercial. */
const useClientId = () => {
    const user = useSession().data?.user as { id?: string; role?: string; clientId?: string } | undefined;
    if (user?.role === "COMMERCIAL") return user.id ? `commercial:${user.id}` : undefined;
    return user?.clientId;
};

export function useClientMeetings() {
    const clientId = useClientId();
    return useQuery({ ...meetingsQuery(clientId ?? ""), enabled: !!clientId, refetchOnWindowFocus: true, retry: 1 });
}

/** Loads the list before it is opened (pointer on a link from the home page). */
export function usePrefetchMeetings() {
    const clientId = useClientId();
    const client = useQueryClient();
    return () => { if (clientId) void client.prefetchQuery(meetingsQuery(clientId)); };
}

/** Shows a change the server just accepted, without waiting for the list to reload. */
export function usePatchMeeting() {
    const clientId = useClientId();
    const client: QueryClient = useQueryClient();
    return (id: string, change: Partial<ClientMeeting>) => {
        const { queryKey } = meetingsQuery(clientId ?? "");
        client.setQueryData<ClientMeeting[]>(queryKey, (list) => list?.map((m) => (m.id === id ? { ...m, ...change } : m)));
        void client.invalidateQueries({ queryKey });
    };
}
