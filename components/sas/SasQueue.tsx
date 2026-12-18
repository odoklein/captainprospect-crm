"use client";

// The sas queue on /manager/rdv (proof instances only): meetings to listen to,
// most urgent first (a « à compléter » the SDR completed goes back on top), with
// the age of the oldest; « à compléter » still with the SDR; meetings without a recording; second listenings asked for. A row opens the
// review in a drawer. The first reviewer of a meeting is not offered its second listening.

import { useState } from "react";
import { Headphones } from "@/components/icons";
import { Drawer } from "@/components/ui";
import { FOCUS_RING } from "@/components/ui/recipes";
import { cn } from "@/lib/utils";
import { formatAge } from "@/lib/sas/rules";
import type { SasQueue as SasQueueData } from "@/lib/sas/service";
import { useSasMode, useSasQueue } from "./hooks";
import { DueLine, SasReviewPanel } from "./SasReviewPanel";
import { formatDateTime } from "./format";

type TabKey = "toListen" | "secondListenings" | "toComplete" | "noRecording";

const TABS: { key: TabKey; label: string }[] = [
    { key: "toListen", label: "À écouter" },
    { key: "secondListenings", label: "Secondes écoutes" },
    { key: "toComplete", label: "À compléter" },
    { key: "noRecording", label: "Sans enregistrement" },
];

type Row = {
    id: string;
    prospect: string;
    companyName: string | null;
    mission: string;
    client: string | null;
    sdr: { id: string; name: string };
    meetingAt: string | null;
    due?: string;
    late?: boolean;
    note?: string;
};

function rowsOf(data: SasQueueData, tab: TabKey): Row[] {
    switch (tab) {
        case "toListen":
            return data.toListen.map((r) => ({
                ...r,
                note: r.priority
                    ? `Complété par le SDR${r.completionNote ? ` : « ${r.completionNote} »` : ""}`
                    : r.returned
                        ? "Revenu après « à compléter », sans retour du SDR"
                        : undefined,
            }));
        case "toComplete":
            return data.toComplete.map((r) => ({ ...r, note: "Chez le SDR jusqu'au délai" }));
        case "noRecording":
            return data.noRecording.map((r) => ({ ...r, note: "Enregistrement à joindre avant le sas" }));
        case "secondListenings":
            return data.secondListenings.filter((r) => r.canTake).map((r) => ({ ...r, note: r.firstReviewer ? `Première écoute : ${r.firstReviewer}` : undefined }));
    }
}

/** `onDecided`: a decision was stored from the queue (the page refreshes its own list). */
export function SasQueue({ onDecided }: { onDecided?: () => void }) {
    const sasRequired = useSasMode();
    const { data, isLoading } = useSasQueue(sasRequired);
    const [tab, setTab] = useState<TabKey>("toListen");
    const [openId, setOpenId] = useState<string | null>(null);
    if (!sasRequired) return null;

    const counts: Record<TabKey, number> = {
        toListen: data?.toListen.length ?? 0,
        secondListenings: data?.secondListenings.filter((r) => r.canTake).length ?? 0,
        toComplete: data?.toComplete.length ?? 0,
        noRecording: data?.noRecording.length ?? 0,
    };
    const ownSecond = data ? data.secondListenings.length - counts.secondListenings : 0;
    const rows = data ? rowsOf(data, tab) : [];

    return (
        <section aria-label="Sas" className="mx-4 mb-3 rounded-panel border border-line bg-surface p-3 shadow-edge sm:mx-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                    <Headphones className="size-4" aria-hidden /> Sas
                </p>
                <p className="text-[12px] text-ink-3" aria-live="polite">
                    {isLoading ? "Chargement…" : `Plus ancien en attente : ${formatAge(data?.oldestAgeMinutes ?? null)}`}
                </p>
            </div>

            <div role="tablist" aria-label="Files du sas" className="mt-2 flex flex-wrap gap-1">
                {TABS.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={cn(
                            "inline-flex items-center gap-1.5 rounded-control px-2.5 py-1 text-[12px] font-medium transition-colors duration-150",
                            tab === t.key ? "bg-surface-2 text-ink" : "text-ink-3 hover:bg-surface-2 hover:text-ink",
                            FOCUS_RING,
                        )}
                    >
                        {t.label}
                        <span className="tabular-nums text-ink-3">{counts[t.key]}</span>
                    </button>
                ))}
            </div>

            <div role="tabpanel" className="mt-2">
                {tab === "secondListenings" && ownSecond > 0 && (
                    <p className="mb-1 text-[12px] text-ink-3">
                        {ownSecond === 1 ? "1 seconde écoute" : `${ownSecond} secondes écoutes`} sur des RDV que vous avez écoutés en premier : à confier à un autre chef de mission.
                    </p>
                )}
                {rows.length === 0 ? (
                    <p className="py-2 text-[12px] text-ink-3">{isLoading ? "" : "Rien ici pour le moment."}</p>
                ) : (
                    <ul className="max-h-64 divide-y divide-line overflow-y-auto">
                        {rows.map((r) => (
                            <li key={r.id}>
                                <button
                                    type="button"
                                    onClick={() => setOpenId(r.id)}
                                    className={cn("flex w-full flex-wrap items-center justify-between gap-2 px-1 py-2 text-left hover:bg-surface-2", FOCUS_RING)}
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate text-[13px] font-medium text-ink">
                                            {r.prospect}
                                            {r.companyName && r.companyName !== r.prospect ? <span className="font-normal text-ink-3"> · {r.companyName}</span> : null}
                                        </span>
                                        <span className="block truncate text-[12px] text-ink-3">
                                            {r.mission}
                                            {r.client ? ` · ${r.client}` : ""} · {r.sdr.name} · RDV {formatDateTime(r.meetingAt)}
                                            {r.note ? ` · ${r.note}` : ""}
                                        </span>
                                    </span>
                                    {r.due && <DueLine due={r.due} late={r.late} />}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            <Drawer isOpen={!!openId} onClose={() => setOpenId(null)} title="Sas" description="Écouter, juger chaque critère, décider" size="lg">
                {openId && <SasReviewPanel actionId={openId} onDecided={() => onDecided?.()} />}
            </Drawer>
        </section>
    );
}
