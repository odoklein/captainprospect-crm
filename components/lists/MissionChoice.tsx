"use client";

import { useMemo, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type MissionOption } from "./import/api";
import { Choice } from "./import/parts";

const STATE: Record<string, string> = { PAUSED: " (en pause)", DRAFT: " (brouillon)", COMPLETED: " (terminée)", ARCHIVED: " (archivée)" };

/** Every mission a list can belong to. */
export function useMissionOptions() {
    return useQuery({
        queryKey: ["list-mission-options"],
        queryFn: () => api<MissionOption[]>("/api/missions?statuses=ACTIVE,PAUSED,DRAFT&limit=500"),
        staleTime: 60_000,
    });
}

/** A mission, found under its client's name. */
export function MissionChoice({
    missions,
    failed,
    value,
    onChange,
    error,
    hint,
    current,
    ref,
}: {
    missions: MissionOption[] | undefined;
    failed: boolean;
    value: string;
    onChange: (id: string) => void;
    error?: string;
    hint?: string;
    /** The list's own mission, offered even when it is over and no longer in the options. */
    current?: { id: string; name: string };
    ref?: Ref<HTMLSelectElement>;
}) {
    const groups = useMemo(() => {
        const byClient = new Map<string, MissionOption[]>();
        for (const m of missions ?? []) {
            const client = m.client?.name ?? "Sans client";
            byClient.set(client, [...(byClient.get(client) ?? []), m]);
        }
        return [...byClient].sort(([a], [b]) => a.localeCompare(b, "fr"));
    }, [missions]);
    const missing = current && missions && !missions.some((m) => m.id === current.id) ? current : null;

    return (
        <Choice
            ref={ref}
            label="Mission"
            value={value}
            muted={!value}
            disabled={!missions}
            error={error ?? (failed ? "Les missions n'ont pas pu être chargées. Rechargez la page." : undefined)}
            hint={hint}
            onChange={(e) => onChange(e.target.value)}
        >
            <option value="">{missions || failed ? "Choisir une mission" : "Chargement des missions"}</option>
            {missing && <option value={missing.id}>{missing.name}</option>}
            {groups.map(([client, items]) => (
                <optgroup key={client} label={client}>
                    {items.map((m) => (
                        <option key={m.id} value={m.id}>
                            {`${m.name}${STATE[m.status] ?? ""}`}
                        </option>
                    ))}
                </optgroup>
            ))}
        </Choice>
    );
}
