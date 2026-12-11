"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, RotateCw, Send } from "@/components/icons";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "@/components/ui/recipes";
import { requestOpenProspect } from "@/lib/search/open-prospect";
import type { ProspectHit } from "@/lib/search/prospects";

// ============================================
// « À envoyer » — calls I ended on « Mail envoyé » with no email after them.
// « Écrire à {nom} » opens the prospect in the Appeler pane (Email tab).
// A secondary action per row: the page's one primary is the hub's « Écrire ».
// ============================================

interface ToSendItem {
    actionId: string;
    at: string;
    note: string | null;
    mission: { id: string; name: string } | null;
    hasEmail: boolean;
    prospect: ProspectHit;
}

export const SDR_TO_SEND_KEY = ["sdr", "emails", "to-send"] as const;

export function useToSend() {
    return useQuery<{ days: number; promised: number; kept: number; items: ToSendItem[] }>({
        queryKey: SDR_TO_SEND_KEY,
        queryFn: async () => {
            const res = await fetch("/api/sdr/emails/to-send", { cache: "no-store" });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || "Chargement impossible");
            return json.data;
        },
        staleTime: 30_000,
        refetchOnWindowFocus: true,
    });
}

const TZ = "Europe/Paris";

/** Calendar day in Paris as a UTC midnight timestamp, so two days subtract cleanly. */
function parisDay(d: Date): number {
    const [y, m, day] = d.toLocaleDateString("fr-CA", { timeZone: TZ }).split("-").map(Number);
    return Date.UTC(y, m - 1, day);
}

/** Calendar days in Paris: « hier » is the day before today, not « less than 48 hours ago ». */
function when(iso: string): string {
    const d = new Date(iso);
    const days = Math.round((parisDay(new Date()) - parisDay(d)) / 86_400_000);
    const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
    if (days <= 0) return `aujourd'hui à ${time}`;
    if (days === 1) return `hier à ${time}`;
    return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short", timeZone: TZ });
}

const VISIBLE = 6;

export function ToSendPanel({ className }: { className?: string }) {
    const router = useRouter();
    const { data, isLoading, isError, refetch, isRefetching } = useToSend();
    const [showAll, setShowAll] = useState(false);

    if (isLoading) {
        return (
            <div className={cn("mb-5 space-y-2 rounded-card bg-surface px-5 py-4 shadow-edge", className)} aria-busy aria-label="Chargement des emails à envoyer">
                <div className="h-4 w-32 animate-pulse rounded bg-surface-3" />
                <div className="h-3 w-3/5 animate-pulse rounded bg-surface-3/70" />
            </div>
        );
    }
    if (isError || !data) {
        return (
            <div className={cn("mb-4 flex items-center gap-2.5 rounded-panel bg-surface-2 px-4 py-2.5 text-[13px] text-ink-2", className)} role="alert">
                <AlertCircle className="size-4 shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">La liste des emails promis n&apos;a pas pu être chargée.</span>
                <button
                    type="button"
                    onClick={() => void refetch()}
                    disabled={isRefetching}
                    className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-semibold text-ink-2 transition-colors hover:bg-surface hover:text-ink disabled:opacity-50", FOCUS_RING)}
                >
                    <RotateCw className={cn("size-3.5", isRefetching && "animate-spin")} aria-hidden /> Réessayer
                </button>
            </div>
        );
    }
    const items = showAll ? data.items : data.items.slice(0, VISIBLE);

    const open = (hit: ProspectHit) => {
        requestOpenProspect(hit);
        router.push("/sdr/action");
    };

    if (data.items.length === 0) {
        if (data.promised === 0) return null;
        return (
            <p className={cn("mb-4 flex items-center gap-2 rounded-panel bg-success-soft px-4 py-3 text-[13px] font-medium text-success-ink", className)}>
                <CheckCircle2 className="size-4" aria-hidden />
                Tous les mails promis au téléphone ces {data.days} derniers jours sont partis.
            </p>
        );
    }

    return (
        <section className={cn("mb-5 rounded-card border border-transparent bg-surface shadow-edge", className)} aria-labelledby="to-send-title">
            <header className="flex items-baseline gap-3 border-b border-line-subtle px-5 py-3.5">
                <h2 id="to-send-title" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
                    À envoyer
                </h2>
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[12px] font-semibold tabular-nums text-warning-ink">{data.items.length}</span>
                <p
                    className="min-w-0 flex-1 truncate text-[13px] text-ink-3"
                    title="Appels terminés sur « Mail envoyé » sans email depuis. « Écrire à » ouvre la fiche sur le poste d'appel, puis touche E."
                >
                    Appels terminés sur « Mail envoyé » sans email depuis. « Écrire à » ouvre la fiche sur le poste d&apos;appel, puis touche E.
                </p>
            </header>
            <ul className="divide-y divide-line-subtle">
                {items.map((item) => {
                    const late = Date.now() - new Date(item.at).getTime() > 86_400_000;
                    return (
                    <li key={item.actionId} className="group flex items-center gap-3 px-5 py-2.5 transition-colors duration-150 hover:bg-surface-2/60">
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-ink" title={item.prospect.contactId ? `${item.prospect.name} chez ${item.prospect.companyName}` : item.prospect.name}>
                                {item.prospect.name}
                                {item.prospect.contactId && <span className="font-normal text-ink-3"> chez {item.prospect.companyName}</span>}
                            </p>
                            <p className="truncate text-[12px] text-ink-3">
                                {item.mission?.name ?? item.prospect.missionName}, appelé <span className={cn(late && "font-semibold text-warning-ink")}>{when(item.at)}</span>
                                {item.note && <span className="text-ink-2">. « {item.note.slice(0, 90)}{item.note.length > 90 ? "…" : ""} »</span>}
                            </p>
                        </div>
                        {!item.hasEmail && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-warning-ink">
                                <AlertCircle className="size-3.5" aria-hidden /> Pas d&apos;adresse
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => open(item.prospect)}
                            title={`Écrire à ${item.prospect.name}`}
                            className={cn(
                                "inline-flex h-9 max-w-[240px] shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink-2 shadow-2xs transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-2 hover:text-ink active:scale-[0.96] motion-reduce:transition-none",
                                FOCUS_RING,
                            )}
                        >
                            <Send size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden className="shrink-0" />
                            <span className="truncate">Écrire à {item.prospect.name}</span>
                        </button>
                    </li>
                    );
                })}
            </ul>
            {data.items.length > VISIBLE && (
                <div className="border-t border-line-subtle px-5 py-2">
                    <button
                        type="button"
                        onClick={() => setShowAll((v) => !v)}
                        aria-expanded={showAll}
                        className={cn("h-8 rounded-lg px-2 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink", FOCUS_RING)}
                    >
                        {showAll ? "Réduire" : `Voir les ${data.items.length - VISIBLE} autres`}
                    </button>
                </div>
            )}
        </section>
    );
}
