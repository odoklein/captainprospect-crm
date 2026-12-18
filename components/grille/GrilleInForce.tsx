"use client";

// SDR, read-only: the grille version in force for the mission, shown with the
// brief (components/sdr/MissionBrief). Nothing when no version was accepted, so a
// mission without a grille looks exactly as before.

import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck } from "@/components/icons";
import { contentOf, formatDay } from "@/lib/grille/view";
import { cn } from "@/lib/utils";
import { fetchGrille, grilleKey } from "./api";
import { GrilleContentView } from "./GrilleContentView";

export function GrilleInForce({ missionId, className }: { missionId: string | null; className?: string }) {
    const { data } = useQuery({
        queryKey: grilleKey(missionId),
        queryFn: ({ signal }) => fetchGrille(missionId as string, signal),
        enabled: Boolean(missionId),
        staleTime: 5 * 60_000,
    });
    const current = data?.current;
    if (!current) return null;
    return (
        <section className={cn("space-y-4", className)} aria-labelledby="grille-in-force-title">
            <div className="flex items-start gap-2.5">
                <ClipboardCheck size={18} strokeWidth={1.75} absoluteStrokeWidth className="mt-0.5 shrink-0 text-primary-700" aria-hidden />
                <div className="min-w-0">
                    <h3 id="grille-in-force-title" className="text-[15px] font-semibold text-ink">
                        Grille en vigueur
                    </h3>
                    <p className="mt-0.5 text-[13px] text-ink-3 text-pretty">
                        Version {current.version}, acceptée par le client le {formatDay(current.acceptedAt)}. Un RDV qui ne remplit pas l&apos;un des critères obligatoires est hors cible.
                    </p>
                </div>
            </div>
            <GrilleContentView content={contentOf(current)} compact />
        </section>
    );
}
