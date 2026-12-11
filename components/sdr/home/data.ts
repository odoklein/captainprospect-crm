"use client";

// The requests behind the quick-access cards. Each has one cache key, so the rail,
// the cards and the pages they open read the same answer.

import { useQuery } from "@tanstack/react-query";
import type { MyStats, MyStatsPeriod } from "@/lib/sdr-stats/types";

export interface CallbacksDue {
    count?: number;
    /** « À faire » (lib/callbacks/due isCallbackDue): late, or due within 30 minutes. */
    dueCount?: number;
    nextCallbackDate?: string | null;
    nextName?: string | null;
}

export interface QuickAccessData {
    rdv: { upcoming: number; today: number; next: { at: string; name: string; company: string | null } | null };
    unreadSms: number;
}

/** Both are marked stale after each recorded result (see app/sdr/action/page.tsx). */
export const QUICK_ACCESS_KEY = ["sdr", "quick-access"] as const;
export const MY_STATS_KEY = ["sdr", "my-stats"] as const;
/** The rail's Agenda badge and the Rappels card; also marked stale after each recorded result. */
export const CALLBACKS_DUE_KEY = ["sdr", "rail", "callbacks-due"] as const;

async function getData<T>(url: string): Promise<T> {
    const res = await fetch(url);
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error || "Chargement impossible");
    return json.data as T;
}

/** Callbacks due now and the next one: the rail's Agenda badge and the Rappels card. */
export function useCallbacksDue() {
    return useQuery<CallbacksDue>({
        queryKey: CALLBACKS_DUE_KEY,
        queryFn: async () => {
            const res = await fetch("/api/sdr/callbacks/count");
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) throw new Error("Rappels indisponibles");
            return json;
        },
        staleTime: 60_000,
        refetchInterval: 2 * 60_000,
    });
}

export function useQuickAccess() {
    return useQuery({
        queryKey: QUICK_ACCESS_KEY,
        queryFn: () => getData<QuickAccessData>("/api/sdr/quick-access"),
        staleTime: 60_000,
        refetchInterval: 3 * 60_000,
    });
}

export function useMyStats(period: MyStatsPeriod) {
    return useQuery({
        queryKey: [...MY_STATS_KEY, period],
        queryFn: () => getData<MyStats>(`/api/sdr/my-stats?period=${period}`),
        staleTime: 60_000,
        // Switching period keeps the figures on screen until the new ones are there.
        placeholderData: (previous: MyStats | undefined) => previous,
    });
}
