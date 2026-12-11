"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, RotateCcw, UserX } from "@/components/icons";
import { LoadError, Modal } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";

export interface AbsentToTreat {
    actionId: string;
    contactId: string | null;
    companyId: string;
    contact: {
        id: string;
        firstName: string | null;
        lastName: string | null;
        title: string | null;
        email: string | null;
        phone: string | null;
        linkedin: string | null;
        status: string;
    } | null;
    company: { id: string; name: string; industry: string | null; website: string | null; country: string | null; phone: string | null };
    campaignId: string;
    channel: string;
    missionId: string | null;
    missionName: string;
    priority: string;
    rdvDate: string | null;
    recontact: string;
    clientNote: string | null;
}

export const ABSENTS_TO_TREAT_QUERY_KEY = ["sdr-absent-rdvs"] as const;

/**
 * The absences this SDR still has to call back (GET /api/sdr/absent-rdvs, rule
 * in app/sdr/meetings/_lib/absence.ts). One query, shared by this button and
 * the banner of Mes RDV, so both always show the same number.
 */
export function useAbsentsToTreat() {
    return useQuery({
        queryKey: ABSENTS_TO_TREAT_QUERY_KEY,
        queryFn: async () => {
            const res = await fetch("/api/sdr/absent-rdvs", { cache: "no-store" });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) {
                throw new Error(json?.error || "Les absents à rappeler n'ont pas pu être chargés. Réessayez dans un instant.");
            }
            return (json.data?.items ?? []) as AbsentToTreat[];
        },
        staleTime: 30_000,
        refetchOnWindowFocus: true,
    });
}

function ageLabel(iso: string | null): string | null {
    if (!iso) return null;
    const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
    if (days === 0) return "aujourd'hui";
    if (days === 1) return "hier";
    return `il y a ${days} j`;
}

interface AbsentsToTreatButtonProps {
    /** Opens the prospect in the action drawer (the same one a queue row opens). */
    onOpen: (item: AbsentToTreat) => void;
    className?: string;
    /** Light variant for the dark card-view header. */
    tone?: "light" | "dark";
    /** Nothing to treat → no button (the table toolbar keeps only what needs a look). */
    hideWhenEmpty?: boolean;
    /** Short label (« Absents ») for a narrow footer. */
    compact?: boolean;
}

/**
 * "Les absents à traiter": one button, available whichever list or mission is
 * selected, that gathers the absent RDVs booked by this SDR. Missions that have
 * been stopped are left out by the API, same as in the call queue.
 */
export function AbsentsToTreatButton({ onOpen, className, tone = "light", hideWhenEmpty = false, compact = false }: AbsentsToTreatButtonProps) {
    const [open, setOpen] = useState(false);
    const { data: items = [], isLoading, isError, refetch, isFetching } = useAbsentsToTreat();

    const count = items.length;
    const hot = count > 0;
    if (hideWhenEmpty && !hot && !open) return null;

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                title="Les prospects absents à leur RDV que vous devez rappeler, toutes listes confondues"
                aria-label={compact ? `Les absents à traiter, ${isLoading ? "chargement" : count}` : undefined}
                className={cn(
                    compact
                        ? cn(
                              "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border border-transparent ps-2.5 pe-2 text-[13px] font-medium shadow-edge transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2",
                              hot ? "bg-danger-soft text-danger-ink hover:bg-danger-soft/70" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                          )
                        : cn(
                              "inline-flex h-9 items-center gap-1.5 rounded-control border border-transparent px-3 text-[13px] font-semibold shadow-edge transition-[background-color,color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none",
                              FOCUS_RING,
                              hot
                                  ? "bg-danger-soft text-danger-ink hover:bg-danger-soft/70"
                                  : tone === "dark"
                                      ? "bg-white/5 text-white/70 hover:bg-white/10"
                                      : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                          ),
                    className,
                )}
            >
                <UserX className="size-3.5" absoluteStrokeWidth aria-hidden />
                {compact ? "Absents" : "Les absents à traiter"}
                <span
                    className={cn(
                        compact ? "rounded-full px-1.5 py-0.5 text-[12px] font-semibold leading-none tabular-nums" : "rounded-full px-1.5 py-0.5 text-[12px] font-bold tabular-nums",
                        hot ? "bg-danger text-white" : "bg-surface-3 text-ink-2",
                    )}
                >
                    {isLoading ? "…" : count}
                </span>
            </button>

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Les absents à traiter"
                description="Vos RDV dont le prospect ne s'est pas présenté, toutes listes confondues. Les missions arrêtées n'y figurent plus."
                size="lg"
            >
                {isError ? (
                    <LoadError what="les absents à rappeler" onRetry={() => refetch()} retrying={isFetching} variant="inline" />
                ) : count === 0 ? (
                    <p className="py-8 text-center text-[14px] text-ink-3 text-pretty">
                        Aucun absent à rappeler pour le moment. Quand un client signale un prospect absent à son RDV, il apparaît ici.
                    </p>
                ) : (
                    <div className="flex flex-col gap-2">
                        {items.map((item) => {
                            const name = [item.contact?.firstName, item.contact?.lastName].filter(Boolean).join(" ") || item.company.name;
                            const age = ageLabel(item.rdvDate);
                            return (
                                <button
                                    key={item.actionId}
                                    type="button"
                                    onClick={() => {
                                        setOpen(false);
                                        onOpen(item);
                                    }}
                                    className={cn(
                                        "flex w-full flex-col gap-1.5 rounded-panel border border-transparent bg-danger-soft/50 px-3 py-2.5 text-left shadow-edge transition-colors duration-150 hover:bg-danger-soft active:scale-[0.99] motion-reduce:active:scale-100",
                                        FOCUS_RING,
                                    )}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-[14px] font-semibold text-ink" title={`${name}, ${item.company.name}`}>
                                                {name}
                                                <span className="ml-2 text-[12px] font-normal text-ink-3">{item.company.name}</span>
                                            </div>
                                            <div className="truncate text-[12px] text-ink-3" title={item.missionName}>
                                                {[item.missionName, age && `manqué ${age}`].filter(Boolean).join(", ")}
                                            </div>
                                        </div>
                                        {item.recontact === "YES" ? (
                                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-warning-line bg-warning-soft px-2 py-0.5 text-[12px] font-semibold text-warning-ink">
                                                <RotateCcw className="size-3" absoluteStrokeWidth aria-hidden /> À recontacter
                                            </span>
                                        ) : (
                                            <span className="shrink-0 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-ink-2">
                                                Recontact possible
                                            </span>
                                        )}
                                        <ArrowRight className="size-3.5 shrink-0 text-ink-3" absoluteStrokeWidth aria-hidden />
                                    </div>
                                    {item.clientNote && (
                                        <p className="whitespace-pre-wrap break-words border-l-2 border-danger-line pl-2.5 text-[12px] italic text-ink-2">
                                            &ldquo;{item.clientNote}&rdquo;
                                        </p>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </Modal>
        </>
    );
}
