"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2 } from "@/components/icons";
import { useToast } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { saveMissionMailbox } from "@/components/missions/MissionMailboxCard";

// ============================================
// « Boîte par mission » on the mailboxes page: every running mission with the
// mailbox its SDRs write from, changeable in place (saves on change). The
// missions without a mailbox are counted up top and can be shown alone.
// ============================================

type MissionRow = {
    id: string;
    name: string;
    status: string;
    clientName: string | null;
    mailboxId: string | null;
    sdrCount: number;
};

type MailboxOption = { id: string; email: string; displayName: string | null };

const OVERVIEW_KEY = ["mission-mailbox-overview"] as const;

export function MissionMailboxOverview({ mailboxes, onChanged }: { mailboxes: MailboxOption[]; onChanged?: () => void }) {
    const queryClient = useQueryClient();
    const { success, error: showError } = useToast();
    const [onlyMissing, setOnlyMissing] = useState(false);
    const [saving, setSaving] = useState<string | null>(null);

    const { data: missions = [], isLoading, isError } = useQuery<MissionRow[]>({
        queryKey: OVERVIEW_KEY,
        queryFn: async () => {
            const res = await fetch("/api/email/mailboxes/mission-overview");
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Chargement impossible");
            return json.data as MissionRow[];
        },
        staleTime: 30_000,
    });

    const byId = useMemo(() => new Map(mailboxes.map((m) => [m.id, m])), [mailboxes]);
    const missing = missions.filter((m) => !m.mailboxId || !byId.has(m.mailboxId)).length;
    const rows = onlyMissing ? missions.filter((m) => !m.mailboxId || !byId.has(m.mailboxId)) : missions;

    const change = async (mission: MissionRow, mailboxId: string | null) => {
        setSaving(mission.id);
        queryClient.setQueryData<MissionRow[]>(OVERVIEW_KEY, (prev) => prev?.map((m) => (m.id === mission.id ? { ...m, mailboxId } : m)));
        try {
            await saveMissionMailbox(mission.id, mailboxId);
            const mb = mailboxId ? byId.get(mailboxId) : null;
            success("Boîte enregistrée", mb ? `${mission.name} : les SDR écrivent depuis ${mb.email}.` : `${mission.name} n'a plus de boîte d'envoi.`);
            onChanged?.();
        } catch (err) {
            queryClient.setQueryData<MissionRow[]>(OVERVIEW_KEY, (prev) => prev?.map((m) => (m.id === mission.id ? { ...m, mailboxId: mission.mailboxId } : m)));
            showError("Boîte non enregistrée", (err as Error).message);
        } finally {
            setSaving(null);
        }
    };

    if (isError) return null;

    return (
        <section className="mt-8" aria-labelledby="mission-mailboxes-title">
            <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1">
                    <h2 id="mission-mailboxes-title" className="text-[15px] font-semibold text-ink">
                        Boîte par mission
                    </h2>
                    <p className="text-[13px] text-ink-3">
                        La boîte depuis laquelle les SDR de chaque mission écrivent. Les SDR affectés peuvent l&apos;utiliser sans y avoir accès.
                    </p>
                </div>
                {missing > 0 && (
                    <button
                        type="button"
                        aria-pressed={onlyMissing}
                        onClick={() => setOnlyMissing((v) => !v)}
                        className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                            FOCUS_RING,
                            onlyMissing ? "border-warning bg-warning text-white" : "border-transparent bg-warning-soft text-warning-ink hover:bg-warning-soft/60",
                        )}
                    >
                        {missing} mission{missing > 1 ? "s" : ""} sans boîte
                    </button>
                )}
            </div>

            <div className="overflow-hidden rounded-card border border-transparent bg-surface shadow-edge">
                {isLoading ? (
                    <div className="space-y-2 p-4">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <div key={i} className="h-9 animate-pulse rounded-lg bg-surface-3" />
                        ))}
                    </div>
                ) : rows.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-ink-3">{onlyMissing ? "Toutes les missions ont une boîte." : "Aucune mission en cours."}</p>
                ) : (
                    <table className="bui-table w-full text-[13px]">
                        <thead className="border-b border-line-subtle bg-surface-2/60 text-left text-xs text-ink-3">
                            <tr>
                                <th className="px-4 py-2.5 font-medium">Mission</th>
                                <th className="hidden px-4 py-2.5 font-medium sm:table-cell">SDR</th>
                                <th className="w-[46%] px-4 py-2.5 font-medium">Boîte d&apos;envoi</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle">
                            {rows.map((m) => {
                                const known = !!m.mailboxId && byId.has(m.mailboxId);
                                return (
                                    <tr key={m.id}>
                                        <td className="px-4 py-2.5">
                                            <Link href={`/manager/missions/${m.id}`} className={cn("font-medium text-ink hover:text-link hover:underline", FOCUS_RING)}>
                                                {m.name}
                                            </Link>
                                            <span className="mt-0.5 block text-[12px] text-ink-3">
                                                {m.clientName ?? "Sans client"}
                                                {m.status === "PAUSED" && <span className="ms-2 rounded-full bg-surface-2 px-2 py-px text-[12px] text-ink-3">En pause</span>}
                                            </span>
                                        </td>
                                        <td className="hidden px-4 py-2.5 tabular-nums text-ink-3 sm:table-cell">{m.sdrCount}</td>
                                        <td className="px-4 py-2">
                                            <label className="relative block">
                                                <span className="sr-only">Boîte d&apos;envoi de {m.name}</span>
                                                <select
                                                    value={known ? m.mailboxId! : ""}
                                                    disabled={saving === m.id}
                                                    onChange={(e) => change(m, e.target.value || null)}
                                                    className={cn(
                                                        "h-9 w-full cursor-pointer appearance-none truncate rounded-control border bg-surface pl-3 pr-8 text-[13px] transition-colors hover:bg-surface-2/60 focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-500/12",
                                                        known ? "border-line text-ink" : "border-warning/40 text-warning-ink",
                                                    )}
                                                >
                                                    <option value="">{m.mailboxId && !known ? "Boîte déconnectée, à remplacer" : "Aucune boîte, à choisir"}</option>
                                                    {mailboxes.map((mb) => (
                                                        <option key={mb.id} value={mb.id}>
                                                            {mb.displayName ? `${mb.email} (${mb.displayName})` : mb.email}
                                                        </option>
                                                    ))}
                                                </select>
                                                {saving === m.id ? (
                                                    <Loader2 className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-ink-4" aria-hidden />
                                                ) : (
                                                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" aria-hidden />
                                                )}
                                            </label>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    );
}
