"use client";

/**
 * Automatisations: every recurring job of Captain AI on one page. What the jobs
 * found or propose is examined on the agent screen, linked from here when
 * something waits.
 */

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Bot, Info } from "@/components/icons";
import { countLabel } from "@/lib/assistant/client/folder-logic";
import { useAgentOverview } from "@/lib/assistant/client/thread-hooks";
import { RunDetail } from "@/components/agent/RunDetail";
import { SettingsTab } from "@/components/agent/SettingsTab";
import { Button } from "@/components/ui/shadcn/button";

export function AutomationsView({ leading }: { leading?: ReactNode }) {
    const [runId, setRunId] = useState<string | null>(null);
    const { data: overview } = useAgentOverview();
    const waiting = overview ? overview.counts.openFindings + overview.counts.pendingProposals : 0;

    return (
        <div className="h-full min-w-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto w-full max-w-5xl space-y-6 px-4 pb-16 pt-4 sm:px-6">
                <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <div className="flex min-w-0 flex-1 basis-72 items-center gap-3">
                        {leading}
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-600 text-white" aria-hidden>
                            <Bot className="size-5" />
                        </span>
                        <div className="min-w-0">
                            <h1 className="text-lg font-semibold leading-6 tracking-tight text-ink">Automatisations</h1>
                            <p className="text-pretty text-[13px] leading-5 text-ink-3">Les veilles et rapports que Captain AI lance seul.</p>
                        </div>
                    </div>
                    <Button asChild variant="outline" size="sm">
                        <Link href="/manager/assistant/agent">
                            {waiting > 0 ? countLabel(waiting, "élément à traiter", "éléments à traiter") : "Voir l’activité"}
                            <ArrowRight aria-hidden />
                        </Link>
                    </Button>
                </header>

                {overview?.degraded && (
                    <p className="flex items-start gap-2 rounded-[10px] border border-warning-line bg-warning-soft px-3 py-2.5 text-[13px] text-warning-ink">
                        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                        Les automatisations ne sont pas encore activées sur cette instance : il manque une mise à jour de la base de données.
                    </p>
                )}

                <SettingsTab onOpenRun={setRunId} />
            </div>
            <RunDetail runId={runId} onClose={() => setRunId(null)} />
        </div>
    );
}
