"use client";

import { useState } from "react";
import { ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";
import { VERDICT_LABEL } from "@/lib/manager-pilotage/forecast";
import type { PilotagePayload } from "@/lib/manager-pilotage/types";
import { LandingHero } from "./LandingHero";

// « Atterrissage du mois », folded: one line (projection / target, verdict).
// The full band (curve, levers, missions) opens below on click.

const VERDICT_TONE: Record<PilotagePayload["forecast"]["verdict"], string> = {
    behind: "bg-warning-soft text-warning-ink",
    on_track: "bg-surface-3 text-ink-2",
    ahead: "bg-success-soft text-success-ink",
    reached: "bg-success-soft text-success-ink",
    no_target: "bg-surface-3 text-ink-3",
};

export function LandingCompact({ data }: { data: PilotagePayload }) {
    const [open, setOpen] = useState(false);
    const f = data.forecast;
    const line =
        f.verdict === "no_target"
            ? "Aucune mission active n’a d’objectif chiffré ce mois."
            : f.verdict === "reached"
              ? `Objectif atteint : ${f.done} RDV pris pour ${f.target} visés.`
              : f.gap >= 0
                ? `${f.projected} RDV attendus au rythme actuel pour ${f.target} visés.`
                : `Il manque ${-f.gap} RDV au rythme actuel.`;

    return (
        <section aria-label={`Atterrissage de ${data.today.monthLabel}`} className="flex flex-col gap-3">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-panel border border-line bg-surface px-5 py-3.5 text-left transition-colors hover:bg-surface-2"
            >
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Atterrissage {data.today.monthLabel}</span>
                <span className="font-display text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-ink">
                    {f.target ? f.projected : f.done}
                    {f.target > 0 && <span className="text-[14px] font-normal text-ink-3"> / {f.target} RDV</span>}
                </span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", VERDICT_TONE[f.verdict])}>{VERDICT_LABEL[f.verdict]}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{line}</span>
                <span className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-medium text-link">
                    {open ? "Masquer" : "Courbe et leviers"}
                    <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden />
                </span>
            </button>
            {open && <LandingHero data={data} />}
        </section>
    );
}
