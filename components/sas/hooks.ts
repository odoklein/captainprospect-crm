"use client";

// Data hooks of the sas screens (manager /manager/rdv, SDR /sdr/meetings).
// One query key prefix, ["sas"], so a decision refreshes every sas view at once.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FollowUp, ReviewInput } from "@/lib/sas/rules";
import type { SasMeetingReview, SasQueue, SasSdrOutcomes } from "@/lib/sas/service";

export const SAS_QUERY_KEY = ["sas"] as const;

async function fetchJson<T>(input: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
        response = await fetch(input, init);
    } catch {
        throw new Error("Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.");
    }
    const json = await response.json().catch(() => null);
    if (!response.ok || !json?.success) {
        throw new Error(json?.error || "La demande n'a pas abouti. Réessayez ; si cela continue, prévenez l'équipe.");
    }
    return json.data as T;
}

const postJson = <T,>(url: string, body: unknown) =>
    fetchJson<T>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Whether this instance sends every meeting through the sas. False while unknown, so nothing changes on agency instances. */
export function useSasMode(): boolean {
    const { data } = useQuery({
        queryKey: [...SAS_QUERY_KEY, "mode"],
        queryFn: () => fetchJson<{ sasRequired: boolean }>("/api/sas/mode"),
        staleTime: 5 * 60_000,
        retry: false,
    });
    return data?.sasRequired === true;
}

export function useSasQueue(enabled: boolean) {
    return useQuery({
        queryKey: [...SAS_QUERY_KEY, "queue"],
        queryFn: () => fetchJson<SasQueue>("/api/sas/queue"),
        enabled,
        refetchInterval: 60_000,
    });
}

export function useSasMeetingReview(actionId: string | null) {
    return useQuery({
        queryKey: [...SAS_QUERY_KEY, "meeting", actionId],
        queryFn: () => fetchJson<SasMeetingReview>(`/api/sas/meetings/${actionId}`),
        enabled: !!actionId,
    });
}

export function useRecordSasReview(actionId: string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: ReviewInput) => postJson<SasMeetingReview>(`/api/sas/meetings/${actionId}/review`, input),
        onSuccess: (data) => {
            qc.setQueryData([...SAS_QUERY_KEY, "meeting", actionId], data);
            void qc.invalidateQueries({ queryKey: [...SAS_QUERY_KEY, "queue"] });
        },
    });
}

export function useSdrSasOutcomes(enabled = true) {
    return useQuery({
        queryKey: [...SAS_QUERY_KEY, "sdr"],
        queryFn: () => fetchJson<SasSdrOutcomes>("/api/sdr/sas"),
        enabled,
        retry: false,
        staleTime: 30_000,
    });
}

export function useRequestSasAppeal() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ actionId, comment }: { actionId: string; comment: string }) =>
            postJson<{ requestedAt: string; due: string }>(`/api/sdr/sas/${actionId}/appeal`, { comment: comment.trim() || null }),
        onSuccess: () => void qc.invalidateQueries({ queryKey: [...SAS_QUERY_KEY, "sdr"] }),
    });
}

export function useCompleteSasMeeting() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ actionId, note }: { actionId: string; note: string }) =>
            postJson<{ completedAt: string }>(`/api/sdr/sas/${actionId}/complete`, { note: note.trim() }),
        onSuccess: () => void qc.invalidateQueries({ queryKey: [...SAS_QUERY_KEY, "sdr"] }),
    });
}

export function useRecordSasFollowUp(actionId: string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (input: { followUp: FollowUp; message?: string | null }) =>
            postJson<SasMeetingReview>(`/api/sas/meetings/${actionId}/follow-up`, input),
        onSuccess: (data) => qc.setQueryData([...SAS_QUERY_KEY, "meeting", actionId], data),
    });
}
