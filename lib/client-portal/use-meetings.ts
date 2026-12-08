"use client";

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import type { ClientMeeting } from "./meetings";

const meetingsQuery = (clientId: string) => ({
    queryKey: ["client", "meetings", clientId],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ClientMeeting[]> => {
        const res = await fetch(`/api/clients/${clientId}/meetings`, { signal });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.error ?? "Rendez-vous indisponibles");
        return json.data?.allMeetings ?? [];
    },
    // Kept half an hour: coming back shows the list at once and refreshes it behind.
    staleTime: 30_000,
    gcTime: 30 * 60_000,
});

const useClientId = () => (useSession().data?.user as { clientId?: string } | undefined)?.clientId;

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
