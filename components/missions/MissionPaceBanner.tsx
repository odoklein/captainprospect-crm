"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDot } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatPercent, formatRate, nextAction, pace, paceLabel, type NextActionKind, type PaceVerdict } from "@/lib/missions/pulse";

// The first thing a manager reads on a mission: is it on pace for its RDV target,
// and what is the one thing to do now. Logic lives in lib/missions/pulse.ts (tested).

interface MissionPaceBannerProps {
    status: string;
    startDate?: string | null;
    endDate?: string | null;
    targetMeetings?: number | null;
    meetings: number;
    sdrCount: number;
    activeLists: number;
    readyLists: number;
    onAction: (kind: NextActionKind) => void;
    onSaveTarget: (target: number | null) => Promise<unknown> | void;
}

const VERDICT_PILL: Record<PaceVerdict, string> = {
    no_target: "bg-slate-100 text-slate-600",
    not_started: "bg-slate-100 text-slate-600",
    early: "bg-slate-100 text-slate-600",
    ahead: "bg-emerald-50 text-emerald-700",
    on_track: "bg-emerald-50 text-emerald-700",
    behind: "bg-amber-50 text-amber-800",
    reached: "bg-emerald-50 text-emerald-700",
    ended: "bg-slate-100 text-slate-600",
};

const NEXT_TONE = {
    danger: { box: "border-red-200 bg-red-50/60", icon: "text-red-600", button: "bg-red-600 text-white hover:bg-red-500" },
    warning: { box: "border-amber-200 bg-amber-50/60", icon: "text-amber-600", button: "bg-amber-500 text-white hover:bg-amber-400" },
    neutral: { box: "border-slate-200 bg-slate-50/60", icon: "text-slate-500", button: "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50" },
    success: { box: "border-emerald-200 bg-emerald-50/60", icon: "text-emerald-600", button: "" },
} as const;

function Bar({ label, value, display, tone, marker }: { label: string; value: number; display: string; tone: "time" | "accent" | "warning"; marker?: number }) {
    return (
        <div>
            <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="text-slate-500">{label}</span>
                <span className="font-semibold tabular-nums text-slate-800">{display}</span>
            </div>
            <div className="relative h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                    className={cn("h-full rounded-full", tone === "time" ? "bg-slate-400" : tone === "warning" ? "bg-amber-500" : "bg-primary-500")}
                    style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }}
                />
                {marker !== undefined && (
                    <span
                        className="absolute inset-y-0 w-0.5 bg-slate-900/60"
                        style={{ left: `${Math.round(Math.max(0, Math.min(1, marker)) * 100)}%` }}
                        aria-hidden
                    />
                )}
            </div>
        </div>
    );
}

export function MissionPaceBanner(props: MissionPaceBannerProps) {
    const { status, startDate, endDate, targetMeetings, meetings, onAction, onSaveTarget } = props;
    const [draft, setDraft] = useState("");
    const [saving, setSaving] = useState(false);

    const p = pace({ target: targetMeetings, meetings, startDate, endDate });
    const next = nextAction({
        status,
        sdrCount: props.sdrCount,
        activeLists: props.activeLists,
        readyLists: props.readyLists,
        pace: p,
        endDate,
        weakest: null,
    });
    const tone = NEXT_TONE[next.tone];
    const NextIcon = next.tone === "success" ? CheckCircle2 : next.tone === "danger" ? AlertTriangle : CircleDot;

    const verdictLine =
        p.verdict === "behind" && p.gap !== null
            ? `${Math.abs(p.gap)} RDV de retard sur le rythme prévu${p.neededPerWeek !== null ? ` : il en faut ${formatRate(p.neededPerWeek)} par semaine` : ""}.`
            : (p.verdict === "ahead" || p.verdict === "on_track") && p.expected !== null
            ? `Rythme prévu à ce jour : ${Math.round(p.expected)} RDV.`
            : p.verdict === "reached"
            ? "Chaque RDV de plus est du bonus."
            : p.verdict === "no_target"
            ? "Fixez un objectif pour savoir si la mission tient le rythme."
            : "";

    const saveTarget = async () => {
        const value = Number(draft);
        if (!Number.isInteger(value) || value <= 0) return;
        setSaving(true);
        try {
            await onSaveTarget(value);
            setDraft("");
        } finally {
            setSaving(false);
        }
    };

    return (
        <section aria-label="Rythme de la mission" className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={cn("rounded-full px-2.5 py-1 font-semibold", VERDICT_PILL[p.verdict])}>{paceLabel(p.verdict)}</span>
                    {p.totalDays > 0 && <span className="text-slate-500">Jour {p.dayIndex} sur {p.totalDays}</span>}
                </p>
                <p className="mt-3 flex items-baseline gap-2">
                    <span className="text-4xl font-semibold tabular-nums text-slate-900">{meetings}</span>
                    <span className="text-sm text-slate-500">
                        {targetMeetings ? `sur ${targetMeetings} RDV visés` : `RDV obtenu${meetings > 1 ? "s" : ""}`}
                    </span>
                </p>
                {verdictLine && <p className="mt-1.5 text-sm text-slate-600">{verdictLine}</p>}

                {p.totalDays > 0 && p.achieved !== null && (
                    <div className="mt-4 space-y-3" role="group" aria-label="Temps écoulé et objectif atteint, sur la même échelle">
                        <Bar label="Temps écoulé" value={p.elapsed} display={formatPercent(p.elapsed)} tone="time" />
                        <Bar
                            label="Objectif atteint"
                            value={Math.min(1, p.achieved)}
                            display={formatPercent(p.achieved)}
                            tone={p.verdict === "behind" ? "warning" : "accent"}
                            marker={p.elapsed}
                        />
                    </div>
                )}

                {!targetMeetings && (
                    <form
                        className="mt-4 flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void saveTarget();
                        }}
                    >
                        <label htmlFor="mission-target" className="text-xs font-medium text-slate-600">RDV visés sur la période</label>
                        <input
                            id="mission-target"
                            inputMode="numeric"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
                            placeholder="Ex. 12"
                            className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                        />
                        <button
                            type="submit"
                            disabled={saving || !draft}
                            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                        >
                            Définir
                        </button>
                    </form>
                )}
            </div>

            <div className={cn("flex items-start gap-3 rounded-xl border p-4", tone.box)}>
                <NextIcon className={cn("mt-0.5 h-5 w-5 shrink-0", tone.icon)} aria-hidden />
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {next.kind === "none" ? "État" : "À faire maintenant"}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{next.title}</p>
                    {next.detail && <p className="mt-1 text-xs leading-5 text-slate-600">{next.detail}</p>}
                    {next.action && next.kind !== "target" && next.kind !== "funnel" && (
                        <button
                            type="button"
                            onClick={() => onAction(next.kind)}
                            className={cn("mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors", tone.button)}
                        >
                            {next.action}
                            <ArrowRight className="h-4 w-4" aria-hidden />
                        </button>
                    )}
                </div>
            </div>
        </section>
    );
}
